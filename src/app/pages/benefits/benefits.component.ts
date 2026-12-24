import { Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin, map, of } from 'rxjs';
import {
  BENEFIT_CATEGORIES,
  BenefitCategory,
  BenefitElection,
  BenefitPlan,
  Coverage,
  Dependant,
  LIFE_EVENTS,
  RELATIONSHIPS,
  SpecialEnrollment,
} from 'src/app/infrastructure/types/benefits';
import { BenefitsService, ElectionDraft } from 'src/app/services/benefits.service';
import { CompensationService } from 'src/app/services/compensation.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { PeopleSectionsComponent } from 'src/app/shared/components/people-sections.component';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { ChangeWindow, changeWindow, coveragesOf, electionProblem, electionsFor, monthlyCost, totalMonthly, windowProblem } from 'src/app/shared/functions/benefits';
import { currencyFor, currentSalary, formatMoney } from 'src/app/shared/functions/pay';
import { offsetDate } from 'src/app/shared/functions/journeys';

type Personal = { elections: BenefitElection[]; specials: SpecialEnrollment[]; salary: number | undefined };
const NOBODY: Personal = { elections: [], specials: [], salary: undefined };

type Draft = { category: BenefitCategory; planId: number | null; coverage: Coverage; dependants: Dependant[]; pensionPercent: number };

@Component({
  selector: 'app-benefits',
  template: `
    <div class="page">
      <app-people-sections />
      <div class="page-header">
        <div>
          <h1>Benefits</h1>
          <p>Health, dental, vision, life cover and pension. Only you and HR see your choices and the people they cover.</p>
        </div>
        @if (canManage()) {
          <div class="page-actions">
            <button class="btn" type="button" (click)="openWindowDialog()">Open an enrollment window</button>
          </div>
        }
      </div>

      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }
      @if (saved()) {
        <p class="alert alert-info" role="status">{{ saved() }}</p>
      }

      @if (data.hasValue()) {
        @if (canManage()) {
          <section class="card" aria-labelledby="enrollment-title">
            <div class="card-header"><h2 id="enrollment-title">Enrollment</h2></div>
            @if (activeWindow(); as w) {
              <p><strong>{{ w.name }}</strong> is open until {{ day(w.closesAt) }}; choices take effect on {{ day(w.effectiveFrom) }}.</p>
              <p class="muted small">{{ chosenInWindow() }} of {{ people().length }} people have made a choice in it so far.</p>
            } @else {
              <p>No enrollment window is open. New joiners can still choose in their first 30 days, and you can open a window for someone after a life event.</p>
            }
            <div class="toolbar">
              <label for="benefits-person">Benefits for</label>
              <select id="benefits-person" class="input" (change)="person.set(+$any($event.target).value || null)">
                <option value="" [selected]="person() === null">Choose a person</option>
                @for (p of people(); track p.id) {
                  <option [value]="p.id" [selected]="p.id === person()">{{ p.firstName }} {{ p.lastName }}</option>
                }
              </select>
              @if (shownPerson() !== null) {
                <button class="btn btn-sm" type="button" (click)="openLifeEvent()">Open a life-event window</button>
              }
            </div>
          </section>
        }

        @if (shownPerson() !== null && personal.hasValue()) {
          @let status = window();
          <p class="alert" [class.alert-info]="status.open" role="status">
            @if (status.open) {
              {{ isSelf() ? 'You can' : firstName() + ' can' }} change {{ isSelf() ? 'your' : 'their' }} benefits until {{ day(status.until) }}
              ({{ status.reason }}). Changes take effect on {{ day(status.effectiveFrom) }}.
            } @else {
              {{ isSelf() ? 'Your' : firstName() + "'s" }} benefits are fixed for now.
              @if (status.nextOpens) { The next enrollment window opens on {{ day(status.nextOpens) }}. }
              After a life event, such as a new baby, ask HR to open a window.
            }
          </p>

          <section class="totals card" aria-label="Monthly cost">
            <div><span class="muted small">{{ isSelf() ? 'You pay' : firstName() + ' pays' }}</span><strong>{{ money(totals().employee) }}</strong><span class="muted small">a month, from pay</span></div>
            <div><span class="muted small">ACME adds</span><strong>{{ money(totals().employer) }}</strong><span class="muted small">a month</span></div>
          </section>

          <section class="card flush" aria-labelledby="choices-title">
            <div class="card-header"><h2 id="choices-title">{{ isSelf() ? 'Your choices' : personName() + "'s choices" }}</h2></div>
            <ul class="choices" role="list">
              @for (row of rows(); track row.category) {
                <li>
                  <div class="what">
                    <span class="muted small">{{ row.category }}</span>
                    <strong>{{ row.current ? describe(row.current) : 'Not chosen yet' }}</strong>
                    @if (row.current?.dependants?.length) {
                      <span class="muted small">Covers {{ names(row.current!.dependants!) }}</span>
                    }
                    @if (row.upcoming; as next) {
                      <span class="badge badge-selected">From {{ day(next.effectiveFrom) }}: {{ describe(next) }}</span>
                    }
                  </div>
                  <div class="cost">
                    @if (row.cost.employee || row.cost.employer) {
                      <span>{{ money(row.cost.employee) }}<span class="muted small"> a month</span></span>
                      @if (row.cost.employer) { <span class="muted small">+ {{ money(row.cost.employer) }} from ACME</span> }
                    } @else {
                      <span class="muted small">{{ row.current?.planId ? 'Free' : '—' }}</span>
                    }
                  </div>
                  @if (canChange()) {
                    <button class="btn btn-sm" type="button" (click)="openChoice(row.category)">
                      Change<span class="visually-hidden"> {{ row.category }}</span>
                    </button>
                  }
                </li>
              }
            </ul>
          </section>
        } @else if (!canManage() && shownPerson() === null) {
          <p class="empty-state">Benefits are for people in the directory.</p>
        }
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Benefits didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading benefits…</p>
      }

      <!-- ---------- Choosing a plan ---------- -->
      <dialog #choiceDialog closedby="any" aria-labelledby="choice-title" class="wide">
        @if (draft(); as d) {
          <h2 id="choice-title">{{ d.category }}</h2>
          <form (submit)="$event.preventDefault(); choose()" novalidate>
            <fieldset class="plans">
              <legend class="visually-hidden">Plan</legend>
              @for (plan of plansIn(d.category); track plan.id) {
                <label class="plan">
                  <input type="radio" name="plan" [checked]="d.planId === plan.id" (change)="pickPlan(plan)" />
                  <span>
                    <strong>{{ plan.name }}</strong>&ngsp;<span class="muted small">· {{ plan.provider }}</span>
                    <span class="muted small block">{{ plan.summary }}</span>
                  </span>
                </label>
              }
              <label class="plan">
                <input type="radio" name="plan" [checked]="d.planId === null" (change)="patch({ planId: null, dependants: [] })" />
                <span><strong>No {{ d.category.toLowerCase() }}</strong> <span class="muted small block">Opt out. You can choose again in the next window.</span></span>
              </label>
            </fieldset>

            @if (draftPlan(); as plan) {
              @if (plan.pension) {
                <div class="field">
                  <label for="pension-percent">You put in {{ d.pensionPercent }}% of your salary</label>
                  <input id="pension-percent" type="range" [min]="plan.pension.minPercent" [max]="plan.pension.maxPercent" step="1"
                    [value]="d.pensionPercent" (input)="patch({ pensionPercent: +$any($event.target).value })" />
                  <span class="hint">ACME matches up to {{ plan.pension.employerMatchUpTo }}%.</span>
                </div>
              } @else {
                <div class="field">
                  <label for="coverage">Who it covers</label>
                  <select id="coverage" (change)="setCoverage($any($event.target).value)">
                    @for (c of coverages(plan); track c) {
                      <option [value]="c" [selected]="c === d.coverage">{{ c }} · {{ money(priceOf(plan, c).employee) }} a month</option>
                    }
                  </select>
                </div>
                @if (d.dependants.length || d.coverage !== 'Just me') {
                  <fieldset class="dependants">
                    <legend>Who else it covers</legend>
                    @for (dep of d.dependants; track $index; let i = $index) {
                      <div class="dependant">
                        <label class="visually-hidden" [for]="'dep-name-' + i">Name</label>
                        <input [id]="'dep-name-' + i" type="text" maxlength="80" placeholder="Full name" [value]="dep.name"
                          (input)="setDependant(i, { name: $any($event.target).value })" />
                        <label class="visually-hidden" [for]="'dep-rel-' + i">Relationship</label>
                        <select [id]="'dep-rel-' + i" (change)="setDependant(i, { relationship: $any($event.target).value })">
                          @for (r of relationships; track r) {
                            <option [value]="r" [selected]="r === dep.relationship">{{ r }}</option>
                          }
                        </select>
                        <label class="visually-hidden" [for]="'dep-dob-' + i">Date of birth</label>
                        <input [id]="'dep-dob-' + i" type="date" [max]="today" [value]="dep.dateOfBirth"
                          (input)="setDependant(i, { dateOfBirth: $any($event.target).value })" />
                        <button class="btn btn-sm btn-ghost" type="button" (click)="removeDependant(i)">
                          Remove<span class="visually-hidden"> {{ dep.name || 'dependant' }}</span>
                        </button>
                      </div>
                    }
                    <button class="btn btn-sm" type="button" (click)="addDependant()">Add someone</button>
                  </fieldset>
                }
              }
            }

            <p class="preview" [class.is-problem]="!!draftProblem()" role="status">
              @if (draftProblem(); as problem) {
                {{ problem }}
              } @else {
                {{ isSelf() ? 'You pay' : firstName() + ' pays' }} {{ money(draftCost().employee) }} a month{{ draftCost().employer ? '; ACME adds ' + money(draftCost().employer) : '' }}.
                From {{ day(effectiveFromLabel()) }}.
              }
            </p>
            <div class="dialog-actions">
              <button class="btn" type="button" (click)="choiceDialog.close()">Cancel</button>
              <button class="btn btn-primary" type="submit" [disabled]="busy() || !!draftProblem()">Confirm choice</button>
            </div>
          </form>
        }
      </dialog>

      <!-- ---------- HR: enrollment window ---------- -->
      <dialog #windowDialog closedby="any" aria-labelledby="window-title">
        <h2 id="window-title">Open an enrollment window</h2>
        <p>Everyone can change their benefits while it's open. Choices take effect on the day you set.</p>
        <form (submit)="$event.preventDefault(); addWindow()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="window-name">Name</label>
              <input id="window-name" type="text" maxlength="80" [value]="windowForm().name" (input)="windowForm.set({ ...windowForm(), name: $any($event.target).value })" />
            </div>
            <div class="field"><label for="window-opens">Opens</label>
              <input id="window-opens" type="date" [value]="windowForm().opensAt" (input)="windowForm.set({ ...windowForm(), opensAt: $any($event.target).value })" /></div>
            <div class="field"><label for="window-closes">Closes</label>
              <input id="window-closes" type="date" [value]="windowForm().closesAt" (input)="windowForm.set({ ...windowForm(), closesAt: $any($event.target).value })" /></div>
            <div class="field span-all"><label for="window-effective">Choices take effect</label>
              <input id="window-effective" type="date" [value]="windowForm().effectiveFrom" (input)="windowForm.set({ ...windowForm(), effectiveFrom: $any($event.target).value })" /></div>
            @if (windowFormProblem(); as problem) {
              <p class="span-all preview is-problem" role="status">{{ problem }}</p>
            }
          </div>
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="windowDialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy() || !!windowFormProblem()">Open window</button>
          </div>
        </form>
      </dialog>

      <!-- ---------- HR: life-event window ---------- -->
      <dialog #lifeDialog closedby="any" aria-labelledby="life-title">
        <h2 id="life-title">Open a window for {{ firstName() }}</h2>
        <p>After a life event, {{ firstName() }} can change their benefits until the day you pick (up to 60 days).</p>
        <form (submit)="$event.preventDefault(); grantLifeEvent()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="life-reason">Life event</label>
              <select id="life-reason" (change)="lifeForm.set({ ...lifeForm(), reason: $any($event.target).value })">
                @for (r of lifeEvents; track r) {
                  <option [value]="r" [selected]="r === lifeForm().reason">{{ r }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="life-until">Open until</label>
              <input id="life-until" type="date" [min]="today" [value]="lifeForm().until" (input)="lifeForm.set({ ...lifeForm(), until: $any($event.target).value })" />
            </div>
          </div>
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="lifeDialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy() || !lifeForm().until">Open window</button>
          </div>
        </form>
      </dialog>
    </div>
  `,
  styles: `
    .toolbar { align-items: center; margin-top: var(--acme-space-3); }
    .toolbar label { font-weight: 600; }
    .card > p { margin: 0 0 var(--acme-space-2); }
    .totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: var(--acme-space-4); }
    .totals div { display: grid; }
    .totals strong { font: 700 var(--acme-text-2xl) / 1.2 var(--acme-font-display); font-variant-numeric: tabular-nums; }
    .choices { list-style: none; margin: 0; padding: 0; }
    .choices li {
      display: flex; align-items: center; gap: var(--acme-space-4); flex-wrap: wrap;
      padding: var(--acme-space-3) var(--acme-space-5); border-top: 1px solid var(--acme-color-border);
    }
    .what { display: grid; gap: 2px; flex: 1 1 16rem; min-width: 0; }
    .what .badge { justify-self: start; }
    .cost { display: grid; text-align: right; font-variant-numeric: tabular-nums; }
    .plans, .dependants { border: 0; margin: 0 0 var(--acme-space-4); padding: 0; display: grid; gap: var(--acme-space-2); }
    .dependants legend { font-weight: 600; margin-bottom: var(--acme-space-2); }
    .plan { display: flex; gap: var(--acme-space-2); align-items: flex-start; }
    .plan input { margin-top: 0.3rem; }
    .block { display: block; }
    .dependant { display: flex; gap: var(--acme-space-2); flex-wrap: wrap; align-items: center; }
    .dependant input[type='text'] { flex: 1 1 10rem; min-width: 0; }
    .field { margin-bottom: var(--acme-space-4); }
    input[type='range'] { width: 100%; }
    .preview { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-text-muted); }
    .preview.is-problem { color: var(--acme-color-danger); }
  `,
  imports: [PeopleSectionsComponent],
})
export class BenefitsComponent {
  /** `?employeeId=` from a profile: HR opens on that person. */
  employeeId = input<string>('');

  private readonly benefits = inject(BenefitsService);
  private readonly compensation = inject(CompensationService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  readonly canManage = inject(PermissionsService).can('ManageBenefits');
  readonly relationships = RELATIONSHIPS;
  readonly lifeEvents = LIFE_EVENTS;
  readonly today = toIsoDate(new Date());

  /** What everyone shares: the people, the plans, the windows, and (for HR) everyone's choices. */
  readonly data = rxResource({
    stream: () =>
      forkJoin({
        employees: this.employeeService.getEmployees(),
        plans: this.benefits.getPlans(),
        windows: this.benefits.getWindows(),
        elections: this.canManage() ? this.benefits.getElections() : of([] as BenefitElection[]),
      }),
  });
  private readonly loaded = computed(() => (this.data.hasValue() ? this.data.value() : { employees: [], plans: [], windows: [], elections: [] }));
  readonly people = computed(() => this.loaded().employees.filter((e) => e.employmentType !== 'Contract').sort((a, b) => a.firstName.localeCompare(b.firstName)));

  readonly person = signal<number | null>(null);
  readonly shownPerson = computed(() => (this.canManage() ? this.person() : (this.access.ownId() ?? null)));
  readonly isSelf = computed(() => this.shownPerson() !== null && this.shownPerson() === this.access.ownId());
  private readonly employee = computed(() => this.loaded().employees.find((e) => e.id === this.shownPerson()));
  readonly personName = computed(() => (this.employee() ? `${this.employee()!.firstName} ${this.employee()!.lastName}` : ''));
  readonly firstName = computed(() => this.employee()?.firstName ?? 'They');
  private readonly currency = computed(() => currencyFor(this.employee()?.location));

  /** The shown person's choices, life-event windows and salary (for pension costs). */
  readonly personal = rxResource({
    params: () => this.shownPerson(),
    stream: ({ params: id }): Observable<Personal> =>
      id === null
        ? of(NOBODY)
        : forkJoin({
            elections: this.benefits.getElections(id),
            specials: this.benefits.getSpecialEnrollments(id),
            salaries: this.compensation.getSalaryChanges(id),
          }).pipe(map(({ elections, specials, salaries }) => ({
            elections,
            specials,
            // Pension is a share of salary, so its cost needs today's salary.
            salary: currentSalary(salaries, id, this.today)?.baseSalary,
          }))),
  });
  private readonly mine = computed<Personal>(() => (this.personal.hasValue() ? this.personal.value() : NOBODY));

  readonly window = computed<ChangeWindow>(() => {
    const employee = this.employee();
    return employee ? changeWindow(employee, this.loaded().windows, this.mine().specials, this.today) : { open: false };
  });
  readonly canChange = computed(() => this.window().open || this.canManage());
  readonly activeWindow = computed(() => this.loaded().windows.find((w) => w.opensAt <= this.today && this.today <= w.closesAt));
  readonly chosenInWindow = computed(() => {
    const window = this.activeWindow();
    return window ? new Set(this.loaded().elections.filter((e) => e.reason === window.name).map((e) => e.employeeId)).size : 0;
  });

  private plan(id: number | undefined) {
    return this.loaded().plans.find((p) => p.id === id);
  }

  readonly rows = computed(() =>
    electionsFor(this.mine().elections, this.shownPerson() ?? -1, this.today).map((row) => ({
      ...row,
      cost: row.current?.planId ? monthlyCost(this.plan(row.current.planId), row.current, this.currency(), this.mine().salary) : { employee: 0, employer: 0 },
    })),
  );
  readonly totals = computed(() => totalMonthly(this.rows().map((r) => r.cost)));

  constructor() {
    effect(() => {
      const id = Number(this.employeeId());
      if (id) this.person.set(id);
    });
  }

  money(amount: number) {
    return formatMoney(amount, this.currency());
  }

  day(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  describe(e: BenefitElection) {
    const plan = this.plan(e.planId);
    if (!plan) return `No ${e.category.toLowerCase()}`;
    if (plan.pension) return `${plan.name}: ${e.pensionPercent}% of salary`;
    return e.coverage && e.coverage !== 'Just me' ? `${plan.name}, ${e.coverage.toLowerCase()}` : plan.name;
  }

  names(dependants: Dependant[]) {
    return dependants.map((d) => d.name).join(', ');
  }

  // ---------- Choosing ----------

  private readonly choiceDialog = viewChild<ElementRef<HTMLDialogElement>>('choiceDialog');
  readonly draft = signal<Draft | null>(null);
  readonly draftPlan = computed(() => this.plan(this.draft()?.planId ?? undefined));

  plansIn(category: BenefitCategory): BenefitPlan[] {
    return this.loaded().plans.filter((p) => p.category === category);
  }

  coverages(plan: BenefitPlan) {
    return coveragesOf(plan, this.currency());
  }

  priceOf(plan: BenefitPlan, coverage: Coverage) {
    return monthlyCost(plan, { coverage }, this.currency(), this.mine().salary);
  }

  patch(changes: Partial<Draft>) {
    this.draft.update((d) => (d ? { ...d, ...changes } : d));
  }

  openChoice(category: BenefitCategory) {
    const row = this.rows().find((r) => r.category === category);
    const latest = row?.upcoming ?? row?.current;
    const plan = this.plan(latest?.planId);
    this.draft.set({
      category,
      planId: latest ? (latest.planId ?? null) : (this.plansIn(category)[0]?.id ?? null),
      coverage: latest?.coverage ?? 'Just me',
      dependants: (latest?.dependants ?? []).map((d) => ({ ...d })),
      pensionPercent: latest?.pensionPercent ?? plan?.pension?.minPercent ?? this.plansIn(category).find((p) => p.pension)?.pension?.minPercent ?? 3,
    });
    this.open(this.choiceDialog());
  }

  pickPlan(plan: BenefitPlan) {
    const coverages = this.coverages(plan);
    const coverage = coverages.includes(this.draft()!.coverage) ? this.draft()!.coverage : coverages[0];
    this.patch({ planId: plan.id, coverage, ...(plan.pension ? { dependants: [] } : {}) });
  }

  /** Changing who it covers keeps only the dependants that coverage can include. */
  setCoverage(coverage: Coverage) {
    const keepPartner = coverage === 'Me and partner' || coverage === 'Family';
    const keepChildren = coverage === 'Me and children' || coverage === 'Family';
    const dependants = this.draft()!.dependants.filter((d) => (d.relationship === 'Partner' ? keepPartner : keepChildren));
    if (keepPartner && !dependants.some((d) => d.relationship === 'Partner')) dependants.unshift({ name: '', relationship: 'Partner', dateOfBirth: '' });
    if (keepChildren && !dependants.some((d) => d.relationship === 'Child')) dependants.push({ name: '', relationship: 'Child', dateOfBirth: '' });
    this.patch({ coverage, dependants });
  }

  addDependant() {
    this.patch({ dependants: [...this.draft()!.dependants, { name: '', relationship: 'Child', dateOfBirth: '' }] });
  }

  setDependant(index: number, changes: Partial<Dependant>) {
    this.patch({ dependants: this.draft()!.dependants.map((d, i) => (i === index ? { ...d, ...changes } : d)) });
  }

  removeDependant(index: number) {
    this.patch({ dependants: this.draft()!.dependants.filter((_, i) => i !== index) });
  }

  /** The choice as it will be sent, checked with the API's own rules. */
  private readonly outgoing = computed<ElectionDraft | null>(() => {
    const d = this.draft();
    const employeeId = this.shownPerson();
    if (!d || employeeId === null) return null;
    if (d.planId === null) return { employeeId, category: d.category };
    const plan = this.plan(d.planId);
    return plan?.pension
      ? { employeeId, category: d.category, planId: d.planId, coverage: 'Just me', pensionPercent: d.pensionPercent }
      : {
          employeeId, category: d.category, planId: d.planId, coverage: d.coverage,
          ...(d.dependants.length ? { dependants: d.dependants.map((x) => ({ ...x, name: x.name.trim() })) } : {}),
        };
  });
  readonly draftProblem = computed(() => {
    const out = this.outgoing();
    return out ? electionProblem(out, this.plan(out.planId), this.currency(), this.today) : null;
  });
  readonly draftCost = computed(() => {
    const out = this.outgoing();
    return out ? monthlyCost(this.plan(out.planId), out, this.currency(), this.mine().salary) : { employee: 0, employer: 0 };
  });
  readonly effectiveFromLabel = computed(() => {
    const w = this.window();
    return w.open ? w.effectiveFrom : this.today;
  });

  choose() {
    const out = this.outgoing();
    if (!out || this.draftProblem()) return;
    const whose = this.isSelf() ? 'your' : `${this.firstName()}'s`;
    this.run(this.benefits.choose(out), `Saved ${whose} ${out.category.toLowerCase()} choice.`, this.choiceDialog());
  }

  // ---------- HR ----------

  private readonly windowDialog = viewChild<ElementRef<HTMLDialogElement>>('windowDialog');
  readonly windowForm = signal({ name: '', opensAt: '', closesAt: '', effectiveFrom: '' });
  readonly windowFormProblem = computed(() => (this.windowForm().name ? windowProblem(this.windowForm()) : null));

  openWindowDialog() {
    this.windowForm.set({ name: '', opensAt: this.today, closesAt: offsetDate(this.today, 14), effectiveFrom: offsetDate(this.today, 30) });
    this.open(this.windowDialog());
  }

  addWindow() {
    if (windowProblem(this.windowForm())) return;
    this.run(this.benefits.addWindow({ ...this.windowForm(), name: this.windowForm().name.trim() }), `Opened ${this.windowForm().name.trim()}.`, this.windowDialog());
  }

  private readonly lifeDialog = viewChild<ElementRef<HTMLDialogElement>>('lifeDialog');
  readonly lifeForm = signal<{ reason: (typeof LIFE_EVENTS)[number]; until: string }>({ reason: LIFE_EVENTS[0], until: '' });

  openLifeEvent() {
    this.lifeForm.set({ reason: LIFE_EVENTS[0], until: offsetDate(this.today, 30) });
    this.open(this.lifeDialog());
  }

  grantLifeEvent() {
    const employeeId = this.shownPerson();
    if (employeeId === null) return;
    this.run(this.benefits.grantSpecialEnrollment({ employeeId, ...this.lifeForm() }), `${this.firstName()} can change their benefits until ${this.day(this.lifeForm().until)}.`, this.lifeDialog());
  }

  // ---------- Shared ----------

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  private open(dialog: ElementRef<HTMLDialogElement> | undefined) {
    if (!dialog) return;
    this.error.set('');
    enableLightDismissFallback(dialog.nativeElement);
    dialog.nativeElement.showModal();
  }

  private run(action: Observable<unknown>, done: string, dialog?: ElementRef<HTMLDialogElement>) {
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.saved.set(done);
        dialog?.nativeElement.close();
        this.data.reload();
        this.personal.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        dialog?.nativeElement.close();
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }
}
