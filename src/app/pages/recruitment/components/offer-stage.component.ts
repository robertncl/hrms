import { HttpErrorResponse } from '@angular/common/http';
import { Component, Input, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Observable, filter, forkJoin, switchMap } from 'rxjs';
import { PAY_CURRENCIES } from 'src/app/infrastructure/types/compensation';
import { DEPARTMENTS, LOCATIONS } from 'src/app/infrastructure/types/employee';
import { EMPLOYMENT_TYPES, ENGAGEMENTS, Offer, OfferAction, OfferTerms, RATE_UNITS } from 'src/app/infrastructure/types/hiring';
import { CompensationService } from 'src/app/services/compensation.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { HiringService } from 'src/app/services/hiring.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { addMonths, daysFromToday, parseIso } from 'src/app/shared/functions/dates';
import { contractCost, formatRate, isLiveOffer, offerLetter, offerProblem } from 'src/app/shared/functions/hiring';
import { nextWorkingDay } from 'src/app/shared/functions/leave';
import { bandFor, bandMidpoint, bandStanding, currencyFor, formatMoney } from 'src/app/shared/functions/pay';
import { CandidateWorkflow } from '../candidate-workflow';

/**
 * Everything between "make an offer" and "yes": writing the terms, HR's
 * approval, sending it and recording the answer.
 */
@Component({
  selector: 'app-offer-stage',
  template: `
    <section class="card stage">
      <h2>Offer</h2>
      @if (workflow.candidate(); as candidate) {
        @if (data.error()) {
          <p class="alert alert-error" role="alert">The offer didn't load. Reload the page to try again.</p>
        } @else if (!data.hasValue()) {
          <p class="loading">Loading the offer…</p>
        } @else if (draft(); as d) {
          <form class="stage" (submit)="$event.preventDefault(); saveTerms(false)" novalidate>
            <div class="form-grid">
              <fieldset class="span-all types">
                <legend>Employment</legend>
                @for (type of types; track type) {
                  <label class="check"><input type="radio" name="offer-type" [checked]="d.employmentType === type" (change)="patch({ employmentType: type })" /> {{ type }}</label>
                }
              </fieldset>
              <div class="field span-all">
                <label for="o-title">Job title</label>
                <input id="o-title" type="text" maxlength="80" [value]="d.title ?? ''" (input)="patch({ title: $any($event.target).value })" />
              </div>
              <div class="field">
                <label for="o-department">Department</label>
                <select id="o-department" (change)="patch({ department: $any($event.target).value })">
                  <option value="" [selected]="!d.department">Choose a department</option>
                  @for (o of departments; track o) { <option [value]="o" [selected]="d.department === o">{{ o }}</option> }
                </select>
              </div>
              <div class="field">
                <label for="o-location">Location</label>
                <select id="o-location" (change)="setLocation($any($event.target).value)">
                  @for (o of locations; track o) { <option [value]="o" [selected]="d.location === o">{{ o }}</option> }
                </select>
              </div>
              <div class="field">
                <label for="o-manager">Reports to</label>
                <select id="o-manager" (change)="patch({ managerId: +$any($event.target).value })">
                  <option value="0" [selected]="!d.managerId">Choose a person</option>
                  @for (p of data.value().people; track p.id) { <option [value]="p.id" [selected]="d.managerId === p.id">{{ p.firstName }} {{ p.lastName }}</option> }
                </select>
              </div>
              <div class="field">
                <label for="o-start">First day</label>
                <input id="o-start" type="date" [min]="today" [value]="d.startDate ?? ''" (input)="patch({ startDate: $any($event.target).value })" />
              </div>
              @if (d.employmentType === 'Permanent') {
                <div class="field">
                  <label for="o-salary">Salary a year</label>
                  <input id="o-salary" type="number" min="1" step="500" [value]="d.baseSalary ?? ''" (input)="patch({ baseSalary: number($event) })" />
                </div>
                <div class="field">
                  <label for="o-probation">Probation (months)</label>
                  <input id="o-probation" type="number" min="0" max="12" [value]="d.probationMonths ?? ''" (input)="patch({ probationMonths: number($event) })" />
                </div>
              } @else {
                <div class="field">
                  <label for="o-end">Last day</label>
                  <input id="o-end" type="date" [value]="d.endDate ?? ''" (input)="patch({ endDate: $any($event.target).value })" />
                </div>
                <div class="field">
                  <label for="o-engagement">Engaged through</label>
                  <select id="o-engagement" (change)="patch({ engagement: $any($event.target).value })">
                    @for (o of engagements; track o) { <option [value]="o" [selected]="d.engagement === o">{{ o }}</option> }
                  </select>
                </div>
                <div class="field">
                  <label for="o-rate">Rate</label>
                  <input id="o-rate" type="number" min="1" step="5" [value]="d.rate ?? ''" (input)="patch({ rate: number($event) })" />
                </div>
                <div class="field">
                  <label for="o-unit">Paid by the</label>
                  <select id="o-unit" (change)="patch({ rateUnit: $any($event.target).value })">
                    @for (o of units; track o) { <option [value]="o" [selected]="d.rateUnit === o">{{ o }}</option> }
                  </select>
                </div>
                @if (d.engagement !== 'Direct') {
                  <div class="field span-all">
                    <label for="o-company">{{ d.engagement === 'Agency' ? 'Agency' : 'Their company' }}</label>
                    <input id="o-company" type="text" maxlength="120" [value]="d.company ?? ''" (input)="patch({ company: $any($event.target).value })" />
                  </div>
                }
              }
              <div class="field">
                <label for="o-currency">Currency</label>
                <select id="o-currency" (change)="patch({ currency: $any($event.target).value })">
                  @for (o of currencies; track o) { <option [value]="o" [selected]="d.currency === o">{{ o }}</option> }
                </select>
              </div>
              <div class="field">
                <label for="o-notice">Notice (weeks)</label>
                <input id="o-notice" type="number" min="0" max="26" [value]="d.noticeWeeks ?? ''" (input)="patch({ noticeWeeks: number($event) })" />
              </div>
              <div class="field span-all">
                <label for="o-expires">Answer by</label>
                <input id="o-expires" type="date" [min]="today" [value]="d.expiresAt ?? ''" (input)="patch({ expiresAt: $any($event.target).value })" />
              </div>
              <div class="field span-all">
                <label for="o-note">Note for HR (optional, never sent to the candidate)</label>
                <textarea id="o-note" rows="2" maxlength="1000" [value]="d.note ?? ''" (input)="patch({ note: $any($event.target).value })"></textarea>
              </div>
            </div>
            @if (payNote(); as note) { <p class="muted small">{{ note }}</p> }
            @if (tried() && problem(); as message) { <p class="alert alert-error" role="alert">{{ message }}</p> }
            @if (error()) { <p class="alert alert-error" role="alert">{{ error() }}</p> }
            <div class="stage-actions">
              @if (current() || last()) {
                <button class="btn btn-ghost" type="button" [disabled]="busy()" (click)="draft.set(null)">Cancel</button>
              } @else {
                <button class="btn btn-ghost" type="button" [disabled]="busy() || workflow.saving()" (click)="workflow.save({ status: 'Rejected' })">Reject candidate</button>
              }
              <button class="btn" type="submit" [disabled]="busy()">Save draft</button>
              <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="saveTerms(true)">{{ decides() ? 'Save and approve' : 'Send for approval' }}</button>
            </div>
          </form>
        } @else if (last(); as offer) {
          <p><span class="badge" [class.badge-good]="offer.status === 'Approved'" [class.badge-warning]="offer.status === 'Awaiting approval' || offer.status === 'Expired'" [class.badge-info]="offer.status === 'Sent'">{{ offer.status }}</span> {{ explain(offer, candidate.firstName) }}</p>
          @if (offer.reason) { <blockquote>{{ offer.reason }}</blockquote> }
          <dl class="details-list">
            <dt>Job</dt><dd>{{ offer.title }}, {{ offer.department }}, {{ offer.location }}</dd>
            <dt>Reports to</dt><dd>{{ managerName(offer.managerId) }}</dd>
            @if (offer.employmentType === 'Permanent') {
              <dt>Salary</dt><dd class="num">{{ money(offer.baseSalary ?? 0, offer.currency) }} a year</dd>
              <dt>First day</dt><dd>{{ day(offer.startDate) }}, {{ offer.probationMonths ? offer.probationMonths + '-month probation' : 'no probation' }}</dd>
            } @else {
              <dt>Rate</dt><dd class="num">{{ rate(offer) }}</dd>
              <dt>Term</dt><dd>{{ day(offer.startDate) }} to {{ day(offer.endDate!) }}</dd>
              <dt>Engaged</dt><dd>{{ offer.engagement }}{{ offer.company ? ': ' + offer.company : '' }}</dd>
            }
            <dt>Notice</dt><dd>{{ offer.noticeWeeks }} weeks</dd>
            <dt>Answer by</dt><dd>{{ day(offer.expiresAt) }}</dd>
            @if (offer.approvedBy) { <dt>Approved by</dt><dd>{{ offer.approvedBy }}, {{ day(offer.approvedAt!) }}</dd> }
          </dl>
          @if (payNote(); as note) { <p class="muted small">{{ note }}</p> }
          @if (offer.note) { <p class="small"><strong>Note for HR:</strong> {{ offer.note }}</p> }

          @if (offer.status === 'Approved' || offer.status === 'Sent') {
            <details>
              <summary>Offer letter</summary>
              <pre class="letter">{{ letter(offer) }}</pre>
              <button class="btn" type="button" (click)="copy(offer)">{{ copied() ? 'Copied' : 'Copy letter' }}</button>
            </details>
          }

          @if (asking(); as ask) {
            <div class="field">
              <label for="o-reason">{{ ask === 'return' ? 'What needs to change?' : 'Why did they say no? (optional)' }}</label>
              <textarea id="o-reason" rows="2" maxlength="500" [value]="reason()" (input)="reason.set($any($event.target).value)"></textarea>
            </div>
          }
          @if (error()) { <p class="alert alert-error" role="alert">{{ error() }}</p> }

          <div class="stage-actions">
            @if (asking(); as ask) {
              <button class="btn btn-ghost" type="button" (click)="asking.set(null)">Cancel</button>
              <button class="btn btn-primary" type="button" [disabled]="busy() || (ask === 'return' && !reason().trim())" (click)="move(offer, ask, reason().trim())">{{ ask === 'return' ? 'Return to draft' : 'Record refusal' }}</button>
            } @else {
              @if (isLive(offer.status)) {
                <button class="btn btn-ghost" type="button" [disabled]="busy()" (click)="move(offer, 'withdraw')">Withdraw offer</button>
              } @else {
                <button class="btn" type="button" [disabled]="busy() || workflow.saving()" (click)="workflow.save({ status: 'Rejected' })">Close application</button>
                <button class="btn btn-primary" type="button" (click)="write(offer)">Write a new offer</button>
              }
              @switch (offer.status) {
                @case ('Draft') {
                  <button class="btn" type="button" (click)="write(offer)">Edit</button>
                  <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="move(offer, 'submit')">{{ decides() ? 'Approve' : 'Send for approval' }}</button>
                }
                @case ('Awaiting approval') {
                  @if (decides()) {
                    <button class="btn" type="button" (click)="ask('return')">Return with a reason</button>
                    <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="move(offer, 'approve')">Approve</button>
                  }
                }
                @case ('Approved') {
                  <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="move(offer, 'send')">Mark as sent</button>
                }
                @case ('Sent') {
                  <button class="btn" type="button" (click)="ask('decline')">Offer declined</button>
                  <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="move(offer, 'accept')">Offer accepted</button>
                }
                @case ('Expired') {
                  <button class="btn" type="button" (click)="ask('decline')">Offer declined</button>
                }
              }
            }
          </div>
        }
      }
    </section>
  `,
  styleUrls: ['./stage.css'],
  styles: `
    .stage > p { margin: 0; }
    .types { display: flex; flex-wrap: wrap; gap: var(--acme-space-4); }
    blockquote { margin: 0; padding-inline-start: var(--acme-space-3); border-inline-start: 3px solid var(--acme-color-border); }
    details summary { cursor: pointer; font-weight: 600; }
    details .letter { margin: var(--acme-space-3) 0; }
  `,
})
export class OfferStageComponent {
  @Input() candidateId!: number;
  readonly workflow = inject(CandidateWorkflow);
  private readonly hiring = inject(HiringService);
  private readonly employees = inject(EmployeeService);
  private readonly compensation = inject(CompensationService);
  /** HR approves offers; what HR writes needs no second step. */
  readonly decides = inject(PermissionsService).can('ManageCompensation');

  readonly types = EMPLOYMENT_TYPES;
  readonly departments = DEPARTMENTS;
  readonly locations = LOCATIONS;
  readonly engagements = ENGAGEMENTS;
  readonly units = RATE_UNITS;
  readonly currencies = PAY_CURRENCIES;
  readonly today = daysFromToday(0);
  readonly isLive = isLiveOffer;
  readonly money = formatMoney;

  readonly data = rxResource({
    params: () => this.workflow.candidate()?.id,
    stream: ({ params: id }) => forkJoin({
      offers: this.hiring.getOffers(id),
      jobs: this.hiring.getJobs(),
      people: this.employees.getEmployees(),
      bands: this.compensation.getPayBands(),
    }),
  });
  readonly last = computed(() => (this.data.hasValue() ? this.data.value().offers.at(-1) : undefined));
  readonly current = computed(() => {
    const last = this.last();
    return last && isLiveOffer(last.status) ? last : undefined;
  });

  /** The terms being written, or null while looking at an offer. */
  readonly draft = signal<Partial<OfferTerms> | null>(null);
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly asking = signal<'return' | 'decline' | null>(null);
  readonly reason = signal('');
  readonly copied = signal(false);
  readonly problem = computed(() => {
    const draft = this.draft();
    return draft && this.data.hasValue() ? offerProblem(draft, this.data.value().people, this.today) : null;
  });

  constructor() {
    // With nothing offered yet, start on the form, filled in from their job.
    toObservable(computed(() => (this.data.hasValue() ? this.data.value() : undefined)))
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => {
        if (!this.last() && !this.draft()) this.write();
      });
  }

  number(event: Event): number | undefined {
    const { value } = event.target as HTMLInputElement;
    return value === '' ? undefined : Number(value);
  }

  patch(changes: Partial<OfferTerms>) {
    this.error.set('');
    this.draft.update((draft) => {
      const next = { ...draft, ...changes };
      // Changing type brings in sensible terms for it, without losing what was typed.
      return changes.employmentType ? { ...this.defaults(next), ...next } : next;
    });
  }

  setLocation(location: OfferTerms['location']) {
    this.patch({ location, currency: currencyFor(location) });
  }

  /** Opens the form, on `from`'s terms or on the job's. */
  write(from?: Offer) {
    if (!this.data.hasValue()) return;
    this.tried.set(false);
    this.error.set('');
    if (from) {
      const fresh = this.defaults(from);
      this.draft.set({
        ...fresh, ...from,
        // An older offer's dates may have passed.
        startDate: from.startDate >= this.today ? from.startDate : fresh.startDate,
        expiresAt: from.expiresAt >= this.today ? from.expiresAt : fresh.expiresAt,
      });
      return;
    }
    const candidate = this.workflow.candidate();
    const job = this.data.value().jobs.find((j) => j.id === candidate?.jobId);
    this.draft.set(this.defaults({
      employmentType: job?.employmentType ?? 'Permanent',
      title: job?.title ?? `${candidate?.level} ${candidate?.position}`,
      ...(job ? { department: job.department, managerId: job.hiringManagerId } : {}),
      location: job?.location ?? 'London',
    }));
  }

  private band(terms: Partial<OfferTerms>) {
    const candidate = this.workflow.candidate();
    if (!candidate || !this.data.hasValue()) return undefined;
    return bandFor(this.data.value().bands, candidate as Parameters<typeof bandFor>[1], terms.currency ?? currencyFor(terms.location));
  }

  private defaults(terms: Partial<OfferTerms>): Partial<OfferTerms> {
    const startDate = terms.startDate || nextWorkingDay(daysFromToday(28), terms.location);
    const currency = terms.currency ?? currencyFor(terms.location);
    const shared = { ...terms, startDate, currency, expiresAt: daysFromToday(7) };
    if (terms.employmentType === 'Contract') {
      return { ...shared, noticeWeeks: 2, rateUnit: 'Day', engagement: 'Agency', endDate: addMonths(startDate, 6) };
    }
    const band = this.band(shared);
    return { ...shared, noticeWeeks: 4, probationMonths: 3, ...(band ? { baseSalary: bandMidpoint(band) } : {}) };
  }

  /** How the pay compares: a salary with its band, a contract with its whole cost. */
  readonly payNote = computed(() => {
    const terms = this.draft() ?? this.last();
    if (!terms) return '';
    const currency = terms.currency ?? 'GBP';
    if (terms.employmentType === 'Contract') {
      const cost = contractCost(terms);
      return cost ? `About ${formatMoney(cost, currency)} for the whole contract, if every working day is worked.` : '';
    }
    const band = this.band(terms);
    if (!band || !terms.baseSalary) return '';
    const range = `${formatMoney(band.min, currency)} to ${formatMoney(band.max, currency)}`;
    const standing = bandStanding(terms.baseSalary, band);
    if (standing === 'within') return `Within the ${range} band for their role and level.`;
    const gap = standing === 'above' ? terms.baseSalary - band.max : band.min - terms.baseSalary;
    return `${formatMoney(gap, currency)} ${standing} the ${range} band for their role and level.`;
  });

  managerName(id: number) {
    const person = this.data.hasValue() ? this.data.value().people.find((p) => p.id === id) : undefined;
    return person ? `${person.firstName} ${person.lastName}` : 'someone who has left';
  }

  day(date: string) {
    return parseIso(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  rate(offer: Offer) {
    return formatRate(offer.rate ?? 0, offer.rateUnit ?? 'Day', offer.currency);
  }

  letter(offer: Offer) {
    return offerLetter(offer, this.managerName(offer.managerId));
  }

  explain(offer: Offer, name: string): string {
    switch (offer.status) {
      case 'Draft':
        return offer.reason ? 'HR sent this back:' : `Written by ${offer.createdBy ?? 'someone'}, not submitted yet.`;
      case 'Awaiting approval':
        return this.decides() ? `${offer.createdBy} is asking you to approve this.` : 'HR has to approve this before it goes out.';
      case 'Approved':
        return `Ready to go. Send ${name} the letter, then mark it as sent.`;
      case 'Sent':
        return `${name} has until ${this.day(offer.expiresAt)} to answer.`;
      case 'Expired':
        return `${name} didn't answer in time. Withdraw it to write another.`;
      case 'Declined':
        return offer.reason ? `${name} said no:` : `${name} said no.`;
      case 'Withdrawn':
        return 'This offer was withdrawn.';
      default:
        return '';
    }
  }

  ask(kind: 'return' | 'decline') {
    this.reason.set('');
    this.error.set('');
    this.asking.set(kind);
  }

  saveTerms(submit: boolean) {
    this.tried.set(true);
    const terms = this.draft();
    if (!terms || this.problem()) return;
    const current = this.current();
    const saved = current ? this.hiring.editOffer(current.id, terms) : this.hiring.writeOffer(this.workflow.candidate()!.id, terms);
    this.run(submit ? saved.pipe(switchMap((offer) => this.hiring.moveOffer(offer.id, 'submit'))) : saved);
  }

  move(offer: Offer, action: OfferAction, reason?: string) {
    this.run(this.hiring.moveOffer(offer.id, action, reason));
  }

  private run(request: Observable<Offer>) {
    this.busy.set(true);
    this.error.set('');
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.draft.set(null);
        this.asking.set(null);
        this.data.reload();
        // The board and the page's own stage follow the offer.
        this.workflow.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }

  async copy(offer: Offer) {
    try {
      await navigator.clipboard.writeText(this.letter(offer));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.copied.set(false);
    }
  }
}
