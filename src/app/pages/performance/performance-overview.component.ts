import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin } from 'rxjs';
import { RATING_LABELS, REVIEW_STAGES, Review, ReviewCycle, ReviewStage } from 'src/app/infrastructure/types/performance';
import { EmployeeService } from 'src/app/services/employee.service';
import { CycleDraft, PerformanceService } from 'src/app/services/performance.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { BarListComponent } from 'src/app/shared/components/bar-list.component';
import { PeopleSectionsComponent } from 'src/app/shared/components/people-sections.component';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { addMonths, toIsoDate } from 'src/app/shared/functions/dates';
import { inScope } from 'src/app/shared/functions/org';
import { cycleProblem, goalSummary, ratingDistribution } from 'src/app/shared/functions/performance';
import { GoalListComponent } from './goal-list.component';

@Component({
  selector: 'app-performance-overview',
  template: `
    <div class="page">
      <app-people-sections />
      <div class="page-header">
        <div>
          <h1>Performance</h1>
          <p>{{ summary() }}</p>
        </div>
        @if (canManage()) {
          <div class="page-actions">
            @if (openCycle(); as cycle) {
              <button class="btn" type="button" [disabled]="busy()" (click)="closeCycle(cycle)">Close {{ cycle.name }}</button>
            } @else {
              <button class="btn btn-primary" type="button" (click)="openStart()">Start a review cycle</button>
            }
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
        @if (ownId() !== undefined) {
          <div class="split even">
            <section class="card" aria-labelledby="own-goals-title">
              <div class="card-header"><h2 id="own-goals-title">Your goals</h2></div>
              <app-goal-list [goals]="ownGoals()" [employeeId]="ownId()!" [canEdit]="true"
                emptyText="No goals yet. Add one to agree it with your manager." (changed)="data.reload()" />
            </section>
            <section class="card" aria-labelledby="own-review-title">
              <div class="card-header"><h2 id="own-review-title">Your reviews</h2></div>
              @if (ownReviews().length) {
                <ul class="reviews" role="list">
                  @for (row of ownReviews(); track row.review.id) {
                    <li>
                      <div>
                        <a [routerLink]="['/performance/reviews', row.review.id]">{{ row.cycle?.name }}</a>
                        <span class="muted small">{{ row.note }}</span>
                      </div>
                      <span class="badge" [class.badge-selected]="row.yourMove" [class.badge-good]="row.review.stage === 'Acknowledged'">
                        {{ row.review.stage }}
                      </span>
                    </li>
                  }
                </ul>
              } @else {
                <p class="empty-state">No reviews yet. You'll get one when the next cycle starts.</p>
              }
            </section>
          </div>
        }

        @if (canReview()) {
          <section class="card flush" aria-labelledby="team-title">
            <div class="card-header">
              <h2 id="team-title">{{ orgWide() ? 'Everyone' : 'Your team' }}{{ openCycle() ? ' · ' + openCycle()!.name : '' }}</h2>
              <label class="visually-hidden" for="stage-filter">Review stage</label>
              <select id="stage-filter" class="input" (change)="stageFilter.set($any($event.target).value)">
                <option value="" [selected]="!stageFilter()">Every stage</option>
                @for (stage of stages; track stage) {
                  <option [value]="stage" [selected]="stage === stageFilter()">{{ stage }} · {{ stageCounts()[stage] }}</option>
                }
              </select>
            </div>
            @if (teamRows().length) {
              <div class="rows">
                @for (row of teamRows(); track row.employee.id) {
                  <div class="row-item team-row">
                    <app-avatar [name]="row.name" size="2.25rem" />
                    <div class="row-body">
                      <a [routerLink]="['/employees/details', row.employee.id]">{{ row.name }}</a>
                      <span class="row-note">{{ row.employee.jobTitle || row.employee.position }} · {{ row.goals }}</span>
                    </div>
                    @if (row.review) {
                      <span class="badge" [class.badge-selected]="row.yourMove">{{ row.review.stage }}</span>
                      <a class="btn btn-sm" [class.btn-primary]="row.yourMove" [routerLink]="['/performance/reviews', row.review.id]">
                        {{ row.yourMove ? 'Write review' : 'Open' }}<span class="visually-hidden"> for {{ row.name }}</span>
                      </a>
                    } @else {
                      <span class="muted small">No review this cycle</span>
                    }
                  </div>
                }
              </div>
            } @else {
              <p class="empty-state">{{ team().length ? 'Nobody at that stage.' : 'Nobody reports to you yet.' }}</p>
            }
          </section>
        }

        @if (canManage()) {
          <div class="split even">
            <section class="card" aria-labelledby="cycles-title">
              <div class="card-header"><h2 id="cycles-title">Review cycles</h2></div>
              <ul class="reviews" role="list">
                @for (row of cycleRows(); track row.cycle.id) {
                  <li>
                    <div>
                      <strong>{{ row.cycle.name }}</strong>
                      <span class="muted small">
                        {{ shortDate(row.cycle.periodStart) }} to {{ shortDate(row.cycle.periodEnd) }} ·
                        {{ row.done }} of {{ row.total }} shared
                      </span>
                    </div>
                    <span class="badge" [class.badge-selected]="row.cycle.status === 'Open'">{{ row.cycle.status }}</span>
                  </li>
                }
              </ul>
            </section>
            <section class="card" aria-labelledby="ratings-title">
              <div class="card-header">
                <h2 id="ratings-title">Ratings</h2>
                <span class="muted small">{{ distributionCycle()?.name }} · {{ ratedCount() }} shared</span>
              </div>
              <app-bar-list [items]="distribution()" label="Shared reviews by rating" />
              <p class="muted small">Use it to calibrate: a cycle where most people land on one rating says more about the scale than the people.</p>
            </section>
          </div>
        }
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Performance didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading performance…</p>
      }

      <dialog #cycleDialog closedby="any" aria-labelledby="cycle-title" class="wide">
        <h2 id="cycle-title">Start a review cycle</h2>
        <p>Everyone who had started by the end of the period gets a review, with their manager as reviewer. People with no manager are reviewed by HR.</p>
        <form (submit)="$event.preventDefault(); startCycle()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="cycle-name">Name</label>
              <input id="cycle-name" type="text" maxlength="80" [value]="cycleForm().name" (input)="patchCycle({ name: value($event) })" />
            </div>
            <div class="field">
              <label for="cycle-start">Period from</label>
              <input id="cycle-start" type="date" [value]="cycleForm().periodStart" (input)="patchCycle({ periodStart: value($event) })" />
            </div>
            <div class="field">
              <label for="cycle-end">Period to</label>
              <input id="cycle-end" type="date" [value]="cycleForm().periodEnd" (input)="patchCycle({ periodEnd: value($event) })" />
            </div>
            <div class="field">
              <label for="cycle-self">Self reviews due</label>
              <input id="cycle-self" type="date" [value]="cycleForm().selfReviewDue" (input)="patchCycle({ selfReviewDue: value($event) })" />
            </div>
            <div class="field">
              <label for="cycle-manager">Manager reviews due</label>
              <input id="cycle-manager" type="date" [value]="cycleForm().managerReviewDue" (input)="patchCycle({ managerReviewDue: value($event) })" />
            </div>
            @if (cycleFormProblem(); as problem) {
              <p class="span-all problem" role="status">{{ problem }}</p>
            }
          </div>
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="cycleDialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy() || !!cycleFormProblem()">Start cycle</button>
          </div>
        </form>
      </dialog>
    </div>
  `,
  styles: `
    .reviews { list-style: none; margin: 0; padding: 0; display: grid; }
    .reviews li {
      display: flex; align-items: center; justify-content: space-between; gap: var(--acme-space-3);
      padding: var(--acme-space-3) 0; border-top: 1px solid var(--acme-color-border);
    }
    .reviews li:first-child { border-top: 0; padding-top: 0; }
    .reviews li > div { display: grid; min-width: 0; }
    .team-row { grid-template-columns: 36px minmax(0, 1fr) auto auto; }
    .team-row .row-body a { font-weight: 600; color: var(--acme-color-text); text-decoration: none; }
    .team-row .row-body a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .card-header select { width: auto; }
    .problem { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
    @media (max-width: 640px) {
      .team-row { grid-template-columns: 36px minmax(0, 1fr); }
      .team-row > .badge, .team-row > .btn { grid-column: 2; justify-self: start; }
      .card-header { flex-wrap: wrap; }
    }
  `,
  imports: [RouterLink, AvatarComponent, BarListComponent, PeopleSectionsComponent, GoalListComponent],
})
export class PerformanceOverviewComponent {
  private readonly performance = inject(PerformanceService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  private readonly permissions = inject(PermissionsService);
  readonly canReview = this.permissions.can('ReviewPerformance');
  readonly canManage = this.permissions.can('ManagePerformance');
  readonly orgWide = this.access.orgWide;
  readonly ownId = this.access.ownId;
  readonly stages = REVIEW_STAGES;
  private readonly today = toIsoDate(new Date());

  readonly data = rxResource({
    stream: () =>
      forkJoin({
        employees: this.employeeService.getEmployees(),
        goals: this.performance.getGoals(),
        cycles: this.performance.getCycles(),
        reviews: this.performance.getReviews(),
      }),
  });
  private readonly loaded = computed(() => (this.data.hasValue() ? this.data.value() : { employees: [], goals: [], cycles: [], reviews: [] }));

  readonly openCycle = computed(() => this.loaded().cycles.find((c) => c.status === 'Open'));

  readonly summary = computed(() => {
    const cycle = this.openCycle();
    if (!cycle) return 'Goals all year round, and reviews when a cycle is open.';
    return `${cycle.name} is open: self reviews are due ${this.shortDate(cycle.selfReviewDue)}, manager reviews ${this.shortDate(cycle.managerReviewDue)}.`;
  });

  readonly ownGoals = computed(() => this.loaded().goals.filter((g) => g.employeeId === this.ownId()));

  /** Is it the viewer's turn on this review? */
  private yourMove(review: Review, cycle: ReviewCycle | undefined): boolean {
    if (cycle?.status !== 'Open') return false;
    if (review.employeeId === this.ownId()) return review.stage === 'Self review' || review.stage === 'Shared';
    return this.canReview() && review.stage === 'Manager review';
  }

  readonly ownReviews = computed(() => {
    const { reviews, cycles } = this.loaded();
    return reviews
      .filter((r) => r.employeeId === this.ownId())
      .map((review) => {
        const cycle = cycles.find((c) => c.id === review.cycleId);
        const yourMove = this.yourMove(review, cycle);
        const note = !yourMove
          ? review.stage === 'Manager review' ? 'With your manager' : review.stage === 'Acknowledged' ? 'Done' : 'Waiting'
          : review.stage === 'Self review' ? `Write your self review by ${this.shortDate(cycle!.selfReviewDue)}` : 'Shared with you: read and acknowledge it';
        return { review, cycle, yourMove, note };
      })
      .sort((a, b) => (b.cycle?.periodEnd ?? '').localeCompare(a.cycle?.periodEnd ?? ''));
  });

  /** The people this viewer reviews: their reporting line, or everyone for HR. */
  readonly team = computed(() => {
    const { employees, goals, reviews } = this.loaded();
    const scope = this.access.of(employees);
    const cycle = this.openCycle() ?? [...this.loaded().cycles].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
    return employees
      .filter((e) => inScope(scope, e.id) && e.id !== this.ownId())
      .map((employee) => {
        const review = reviews.find((r) => r.employeeId === employee.id && r.cycleId === cycle?.id);
        return {
          employee,
          name: `${employee.firstName} ${employee.lastName}`,
          goals: goalSummary(goals.filter((g) => g.employeeId === employee.id)),
          review,
          yourMove: !!review && this.yourMove(review, cycle),
        };
      })
      // Reviews waiting on you first, then by name.
      .sort((a, b) => Number(b.yourMove) - Number(a.yourMove) || a.name.localeCompare(b.name));
  });

  readonly stageFilter = signal<'' | ReviewStage>('');
  readonly teamRows = computed(() => this.team().filter((row) => !this.stageFilter() || row.review?.stage === this.stageFilter()));
  readonly stageCounts = computed(() =>
    Object.fromEntries(REVIEW_STAGES.map((stage) => [stage, this.team().filter((row) => row.review?.stage === stage).length])) as Record<ReviewStage, number>);

  readonly cycleRows = computed(() => {
    const { cycles, reviews } = this.loaded();
    return [...cycles]
      .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
      .map((cycle) => {
        const own = reviews.filter((r) => r.cycleId === cycle.id);
        return { cycle, total: own.length, done: own.filter((r) => r.stage === 'Shared' || r.stage === 'Acknowledged').length };
      });
  });

  /** Ratings for the open cycle once any are shared, otherwise the last one. */
  readonly distributionCycle = computed(() => {
    const rows = this.cycleRows();
    return (rows.find((r) => r.done > 0) ?? rows[0])?.cycle;
  });
  private readonly distributionReviews = computed(() => this.loaded().reviews.filter((r) => r.cycleId === this.distributionCycle()?.id));
  readonly ratedCount = computed(() => this.distributionReviews().filter((r) => r.manager?.submittedAt).length);
  readonly distribution = computed(() =>
    ratingDistribution(this.distributionReviews()).map(({ rating, count }) => ({ label: `${rating} · ${RATING_LABELS[rating]}`, value: count })),
  );

  // ---------- Cycles ----------

  private readonly cycleDialog = viewChild<ElementRef<HTMLDialogElement>>('cycleDialog');
  readonly cycleForm = signal<CycleDraft>({ name: '', periodStart: '', periodEnd: '', selfReviewDue: '', managerReviewDue: '' });
  readonly cycleFormProblem = computed(() => (this.cycleForm().name ? cycleProblem(this.cycleForm()) : null));

  patchCycle(changes: Partial<CycleDraft>) {
    this.cycleForm.update((form) => ({ ...form, ...changes }));
  }

  openStart() {
    const last = [...this.loaded().cycles].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
    // The new period picks up where the last one ended.
    const start = last ? this.inDays(1, last.periodEnd) : addMonths(this.today, -6);
    this.cycleForm.set({
      name: '',
      periodStart: start > this.today ? this.today : start,
      periodEnd: this.today,
      selfReviewDue: this.inDays(14),
      managerReviewDue: this.inDays(28),
    });
    const dialog = this.cycleDialog()?.nativeElement;
    if (!dialog) return;
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  startCycle() {
    const form = this.cycleForm();
    if (cycleProblem(form)) return;
    this.run(this.performance.startCycle({ ...form, name: form.name.trim() }), `Started ${form.name.trim()}. Everyone has a review to write.`);
    this.cycleDialog()?.nativeElement.close();
  }

  closeCycle(cycle: ReviewCycle) {
    this.run(this.performance.closeCycle(cycle.id), `Closed ${cycle.name}. Its reviews can no longer change.`);
  }

  // ---------- Helpers ----------

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  private run(action: Observable<unknown>, done: string) {
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.saved.set(done);
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }

  private inDays(days: number, from = this.today) {
    const d = new Date(`${from}T00:00:00`);
    d.setDate(d.getDate() + days);
    return toIsoDate(d);
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  shortDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
}
