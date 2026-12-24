import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, forkJoin } from 'rxjs';
import { CONTRACT_NOTICE_DAYS, Contract, RATE_UNITS, RateUnit } from 'src/app/infrastructure/types/hiring';
import { EmployeeService } from 'src/app/services/employee.service';
import { HiringService } from 'src/app/services/hiring.service';
import { JourneyService } from 'src/app/services/journey.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { addMonths, daysFromToday, daysUntil, parseIso } from 'src/app/shared/functions/dates';
import { contractCost, extensionProblem, extensionStart, formatRate, latestContract } from 'src/app/shared/functions/hiring';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { formatMoney } from 'src/app/shared/functions/pay';
import { HiringSectionsComponent } from './hiring-sections.component';

@Component({
  selector: 'app-contracts',
  template: `
    <div class="page">
      <app-hiring-sections />
      <div class="page-header">
        <div>
          <h1>Contract staff</h1>
          <p>{{ summary() }}</p>
        </div>
      </div>

      @if (error()) { <p class="alert alert-error" role="alert">{{ error() }}</p> }
      @if (saved()) { <p class="alert alert-info" role="status">{{ saved() }}</p> }

      @if (data.hasValue()) {
        <div class="rows">
          @for (row of rows(); track row.person.id) {
            <div class="row-item contract-row">
              <app-avatar [name]="row.name" size="2.25rem" />
              <div class="row-body">
                <a [routerLink]="['/employees/details', row.person.id]">{{ row.name }}</a>
                <span class="row-note">{{ row.person.jobTitle }} · {{ row.last.engagement === 'Direct' ? 'engaged directly' : row.last.company }}</span>
              </div>
              <div class="terms small">
                <span>
                  {{ row.days < 0 ? 'Ended' : 'Until' }} {{ day(row.last.endDate) }}
                  @if (row.leaving) {
                    <span class="badge">Leaving</span>
                  } @else if (row.days < 0) {
                    <span class="badge badge-critical">Lapsed</span>
                  } @else if (row.days <= noticeDays) {
                    <span class="badge badge-warning">{{ row.days === 0 ? 'Last day today' : row.days + (row.days === 1 ? ' day left' : ' days left') }}</span>
                  }
                </span>
                <span class="muted">
                  @if (row.last.rate) { {{ rate(row.last) }} · }
                  {{ row.count === 1 ? 'first contract' : row.count + ' contracts' }}, since {{ day(row.since) }}
                </span>
              </div>
              <div class="row-actions">
                @if (!row.leaving) {
                  @if (runsJourneys()) {
                    <button class="btn btn-ghost" type="button" [disabled]="busy()" [attr.aria-label]="'Start offboarding ' + row.name" (click)="offboard(row.person.id, row.last)">Start offboarding</button>
                  }
                  @if (mayExtend()) {
                    <button class="btn" type="button" [disabled]="busy()" [attr.aria-label]="'Extend ' + row.name + '’s contract'" (click)="openExtend(row.last)">Extend</button>
                  }
                }
              </div>
            </div>
          } @empty {
            <p class="empty-state">No contract staff you can see. They join through a contract offer.</p>
          }
        </div>
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Contracts didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading contracts…</p>
      }

      <dialog #dialog closedby="any" aria-labelledby="extend-title">
        @if (extending(); as last) {
          <h2 id="extend-title">Extend {{ firstName(last.employeeId) }}'s contract</h2>
          <p>A new term follows on from {{ day(last.endDate) }}. Earlier terms are kept.</p>
          <form (submit)="$event.preventDefault(); extend()" novalidate>
            <div class="form-grid">
              <div class="field span-all">
                <label for="x-end">New last day</label>
                <input id="x-end" type="date" [value]="form().endDate" (input)="patch({ endDate: $any($event.target).value })" />
              </div>
              <div class="field">
                <label for="x-rate">Rate ({{ last.currency }})</label>
                <input id="x-rate" type="number" min="1" step="5" [value]="form().rate" (input)="patch({ rate: +$any($event.target).value })" />
              </div>
              <div class="field">
                <label for="x-unit">Paid by the</label>
                <select id="x-unit" (change)="patch({ rateUnit: $any($event.target).value })">
                  @for (o of units; track o) { <option [value]="o" [selected]="form().rateUnit === o">{{ o }}</option> }
                </select>
              </div>
            </div>
            <p class="small" role="status">{{ problem() ?? costNote() }}</p>
            <div class="dialog-actions">
              <button class="btn" type="button" (click)="dialog.close()">Cancel</button>
              <button class="btn btn-primary" type="submit" [disabled]="busy() || !!problem()">Extend contract</button>
            </div>
          </form>
        }
      </dialog>
    </div>
  `,
  styles: `
    .contract-row { grid-template-columns: 36px minmax(0, 1fr) minmax(14rem, 20rem) auto; }
    .contract-row .row-body a { font-weight: 600; color: var(--acme-color-text); text-decoration: none; }
    .contract-row .row-body a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .terms { display: grid; gap: 2px; }
    @media (max-width: 860px) {
      .contract-row { grid-template-columns: 36px minmax(0, 1fr); }
      .terms, .contract-row .row-actions { grid-column: 2; }
    }
  `,
  imports: [RouterLink, AvatarComponent, HiringSectionsComponent],
})
export class ContractsComponent {
  private readonly hiring = inject(HiringService);
  private readonly employees = inject(EmployeeService);
  private readonly journeys = inject(JourneyService);
  private readonly permissions = inject(PermissionsService);
  readonly mayExtend = this.permissions.can('ManageCompensation');
  readonly runsJourneys = this.permissions.can('ManageJourneys');
  readonly units = RATE_UNITS;
  readonly noticeDays = CONTRACT_NOTICE_DAYS;
  private readonly today = daysFromToday(0);

  readonly data = rxResource({
    stream: () => forkJoin({ contracts: this.hiring.getContracts(), people: this.employees.getEmployees(), journeys: this.journeys.getJourneys() }),
  });

  /** One row per person, the soonest to end first. */
  readonly rows = computed(() => {
    if (!this.data.hasValue()) return [];
    const { contracts, people, journeys } = this.data.value();
    return people
      .flatMap((person) => {
        const last = latestContract(contracts, person.id);
        if (!last) return [];
        const own = contracts.filter((c) => c.employeeId === person.id);
        return [{
          person, last, count: own.length,
          name: `${person.firstName} ${person.lastName}`,
          since: own.map((c) => c.startDate).sort()[0],
          days: daysUntil(last.endDate, this.today),
          leaving: journeys.some((j) => j.employeeId === person.id && j.kind === 'Offboarding' && j.status !== 'Cancelled'),
        }];
      })
      .sort((a, b) => a.last.endDate.localeCompare(b.last.endDate));
  });

  readonly summary = computed(() => {
    const rows = this.rows();
    if (!rows.length) return 'People working for a fixed term, at a day or hourly rate.';
    const ending = rows.filter((r) => !r.leaving && r.days <= CONTRACT_NOTICE_DAYS).length;
    return `${rows.length} ${rows.length === 1 ? 'person' : 'people'} on contract.${ending ? ` ${ending} to extend or let go within ${CONTRACT_NOTICE_DAYS} days.` : ''}`;
  });

  day(date: string) {
    return parseIso(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  rate(contract: Contract) {
    return formatRate(contract.rate ?? 0, contract.rateUnit ?? 'Day', contract.currency ?? 'GBP');
  }

  private person(id: number) {
    return this.data.hasValue() ? this.data.value().people.find((p) => p.id === id) : undefined;
  }

  firstName(id: number) {
    return this.person(id)?.firstName ?? 'their';
  }

  // ---------- Extend or let go ----------

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly extending = signal<Contract | null>(null);
  readonly form = signal<{ endDate: string; rate: number; rateUnit: RateUnit }>({ endDate: '', rate: 0, rateUnit: 'Day' });
  readonly problem = computed(() => {
    const last = this.extending();
    return last ? extensionProblem(this.form(), last, this.today) : null;
  });
  readonly costNote = computed(() => {
    const last = this.extending();
    if (!last) return '';
    const cost = contractCost({ ...this.form(), startDate: extensionStart(last, this.today), location: this.person(last.employeeId)?.location });
    return `About ${formatMoney(cost, last.currency ?? 'GBP')} for the new term, if every working day is worked.`;
  });

  patch(changes: Partial<ReturnType<typeof this.form>>) {
    this.form.update((form) => ({ ...form, ...changes }));
  }

  openExtend(last: Contract) {
    this.extending.set(last);
    this.form.set({ endDate: addMonths(extensionStart(last, this.today), 3), rate: last.rate ?? 0, rateUnit: last.rateUnit ?? 'Day' });
    const dialog = this.dialog().nativeElement;
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  extend() {
    const last = this.extending();
    if (!last || this.problem()) return;
    const { employeeId } = last;
    const { endDate } = this.form();
    this.run(this.hiring.extendContract({ employeeId, ...this.form() }), `${this.firstName(employeeId)}'s contract now runs until ${this.day(endDate)}.`);
  }

  offboard(employeeId: number, last: Contract) {
    const date = last.endDate < this.today ? this.today : last.endDate;
    this.run(this.journeys.startJourney({ employeeId, kind: 'Offboarding', date }), `Started offboarding for ${this.firstName(employeeId)}. Their last day is ${this.day(date)}.`);
  }

  private run(request: Observable<unknown>, done: string) {
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    request.subscribe({
      next: () => {
        this.finish();
        this.saved.set(done);
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.finish();
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }

  private finish() {
    this.busy.set(false);
    this.dialog().nativeElement.close();
  }
}
