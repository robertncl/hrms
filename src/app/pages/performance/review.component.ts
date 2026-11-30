import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin, map, switchMap } from 'rxjs';
import { RATING_LABELS, REVIEW_STAGES, Rating, Review, ReviewPart } from 'src/app/infrastructure/types/performance';
import { EmployeeService } from 'src/app/services/employee.service';
import { PerformanceService, ReviewDraft } from 'src/app/services/performance.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { formatLongDate } from 'src/app/shared/functions/tenure';
import { managerCanWrite, reviewPartProblem } from 'src/app/shared/functions/performance';
import { GoalListComponent } from './goal-list.component';

type Side = 'self' | 'manager';
const blank = (part?: ReviewPart): ReviewDraft => ({ rating: part?.rating, highlights: part?.highlights ?? '', growth: part?.growth ?? '' });

@Component({
  selector: 'app-review',
  template: `
    <div class="page narrow">
      @if (data.hasValue()) {
        @let review = data.value().review;
        @let person = employee();
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a routerLink="/performance">Performance</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{{ cycle()?.name }} · {{ personName() }}</span>
        </nav>

        <div class="page-header">
          <div>
            <h1>{{ isSelf() ? 'Your ' + (cycle()?.name ?? 'review').toLowerCase() : personName() }}</h1>
            <p>
              {{ cycle()?.name }} · {{ shortDate(cycle()?.periodStart) }} to {{ shortDate(cycle()?.periodEnd) }}
              @if (person?.jobTitle) { · {{ person!.jobTitle }} }
            </p>
          </div>
        </div>

        <ol class="steps" aria-label="Review progress">
          @for (stage of stages; track stage; let i = $index) {
            <li [class.is-done]="stageIndex() > i" [class.is-current]="stageIndex() === i"
              [attr.aria-current]="stageIndex() === i ? 'step' : null">{{ stage }}</li>
          }
        </ol>

        @if (error()) {
          <p class="alert alert-error" role="alert">{{ error() }}</p>
        }
        @if (saved()) {
          <p class="alert alert-info" role="status">{{ saved() }}</p>
        }
        @if (cycle()?.status === 'Closed') {
          <p class="alert alert-info">This cycle is closed, so the review can no longer change.</p>
        }

        @if (canAcknowledge()) {
          <section class="callout" aria-label="Acknowledge">
            <div class="callout-body">
              <strong>Your review has been shared</strong>
              <span>Read it below, then acknowledge it so {{ review.manager?.author || 'your manager' }} knows you have.</span>
            </div>
            <button class="btn btn-sm btn-primary" type="button" [disabled]="busy()" (click)="acknowledge()">Acknowledge</button>
          </section>
        }

        @for (side of sides; track side) {
          @let part = side === 'self' ? review.self : review.manager;
          <section class="card" [attr.aria-labelledby]="side + '-title'">
            <div class="card-header">
              <h2 [id]="side + '-title'">{{ side === 'self' ? 'Self review' : "Manager's review" }}</h2>
              @if (part?.submittedAt) {
                <span class="muted small">{{ part!.author }} · {{ shortDate(part!.submittedAt) }}</span>
              } @else if (part) {
                <span class="badge">Draft</span>
              }
            </div>

            @if (canWrite(side)) {
              <form (submit)="$event.preventDefault(); save(side, true)" novalidate>
                <fieldset class="ratings">
                  <legend>{{ side === 'self' ? 'How did your period go?' : 'Overall rating' }}</legend>
                  @for (r of ratings; track r) {
                    <label class="rating">
                      <input type="radio" [name]="side + '-rating'" [value]="r" [checked]="draft(side).rating === r"
                        (change)="patch(side, { rating: r })" />
                      <span><strong>{{ r }}</strong> {{ ratingLabels[r] }}</span>
                    </label>
                  }
                </fieldset>
                <div class="field">
                  <label [for]="side + '-highlights'">{{ side === 'self' ? 'What went well' : 'What went well' }}</label>
                  <textarea [id]="side + '-highlights'" rows="4" maxlength="2000" [value]="draft(side).highlights"
                    (input)="patch(side, { highlights: value($event) })"></textarea>
                </div>
                <div class="field">
                  <label [for]="side + '-growth'">{{ side === 'self' ? 'What you want to work on next' : 'What to work on next' }}</label>
                  <textarea [id]="side + '-growth'" rows="4" maxlength="2000" [value]="draft(side).growth"
                    (input)="patch(side, { growth: value($event) })"></textarea>
                </div>
                @if (problem(side); as problem) {
                  <p class="problem" role="status">{{ problem }}</p>
                }
                <p class="muted small">
                  {{ side === 'self'
                    ? 'Submitting sends it to ' + (managerName() || 'HR') + ". You can't change it afterwards."
                    : 'Submitting shares the review with ' + firstName() + ". You can't change it afterwards." }}
                </p>
                <div class="form-actions">
                  <button class="btn" type="button" [disabled]="busy()" (click)="save(side, false)">Save draft</button>
                  <button class="btn btn-primary" type="submit" [disabled]="busy() || !!problem(side)">
                    {{ side === 'self' ? 'Submit self review' : 'Share with ' + firstName() }}
                  </button>
                </div>
              </form>
            } @else if (part?.submittedAt) {
              <dl class="answers">
                <dt>Rating</dt>
                <dd><strong>{{ part!.rating }}</strong> · {{ part!.rating ? ratingLabels[part!.rating] : '—' }}</dd>
                <dt>What went well</dt><dd>{{ part!.highlights }}</dd>
                <dt>What to work on next</dt><dd>{{ part!.growth }}</dd>
              </dl>
            } @else {
              <p class="empty-state">{{ waitingText(side) }}</p>
            }
          </section>
        }

        @if (person) {
          <section class="card" aria-labelledby="goals-title">
            <div class="card-header">
              <h2 id="goals-title">{{ isSelf() ? 'Your goals' : firstName() + "'s goals" }}</h2>
            </div>
            <app-goal-list [goals]="data.value().goals" [employeeId]="person.id" [canEdit]="canEditGoals()"
              (changed)="data.reload()" />
          </section>
        }
      } @else if (data.error()) {
        <section class="card empty-state">
          <h1>Review not found</h1>
          <p>It may be someone else's, or the cycle was removed. <a routerLink="/performance">Back to Performance</a></p>
        </section>
      } @else {
        <p class="loading">Loading the review…</p>
      }
    </div>
  `,
  styles: `
    .steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--acme-space-2); counter-reset: step; }
    .steps li {
      counter-increment: step;
      padding: var(--acme-space-2) 0;
      border-top: 4px solid var(--acme-color-border);
      font-size: var(--acme-text-sm);
      color: var(--acme-color-text-muted);
    }
    .steps li::before { content: counter(step) '. '; }
    .steps li.is-done { border-top-color: var(--acme-color-text); color: var(--acme-color-text); }
    .steps li.is-current { border-top-color: var(--acme-color-primary); color: var(--acme-color-text); font-weight: 600; }
    form { display: grid; gap: var(--acme-space-4); }
    .ratings { border: 0; margin: 0; padding: 0; display: grid; gap: var(--acme-space-2); }
    .ratings legend { font-weight: 600; margin-bottom: var(--acme-space-2); }
    .rating { display: flex; align-items: center; gap: var(--acme-space-2); font-size: var(--acme-text-sm); }
    .problem { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
    form p { margin: 0; }
    .form-actions { display: flex; gap: var(--acme-space-2); justify-content: flex-end; flex-wrap: wrap; }
    .answers { display: grid; gap: var(--acme-space-1); margin: 0; }
    .answers dt { font-size: var(--acme-text-sm); color: var(--acme-color-text-muted); margin-top: var(--acme-space-2); }
    .answers dd { margin: 0; white-space: pre-line; }
    @media (max-width: 640px) { .steps { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `,
  imports: [RouterLink, GoalListComponent],
})
export class ReviewComponent {
  /** Route parameter. */
  id = input.required<string>();

  private readonly performance = inject(PerformanceService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  private readonly permissions = inject(PermissionsService);
  private readonly canReview = this.permissions.can('ReviewPerformance');

  readonly stages = REVIEW_STAGES;
  readonly sides: Side[] = ['self', 'manager'];
  readonly ratings: Rating[] = [1, 2, 3, 4, 5];
  readonly ratingLabels = RATING_LABELS;
  private readonly today = toIsoDate(new Date());

  readonly data = rxResource({
    params: () => Number(this.id()),
    stream: ({ params: id }) =>
      this.performance.getReview(id).pipe(
        switchMap((review) =>
          forkJoin({
            employees: this.employeeService.getEmployees(),
            cycles: this.performance.getCycles(),
            goals: this.performance.getGoals(review.employeeId),
          }).pipe(map((rest) => ({ review, ...rest }))),
        ),
      ),
  });

  private readonly review = computed<Review | undefined>(() => (this.data.hasValue() ? this.data.value().review : undefined));
  readonly cycle = computed(() => (this.data.hasValue() ? this.data.value().cycles.find((c) => c.id === this.review()?.cycleId) : undefined));
  readonly employee = computed(() => (this.data.hasValue() ? this.data.value().employees.find((e) => e.id === this.review()?.employeeId) : undefined));
  readonly personName = computed(() => (this.employee() ? `${this.employee()!.firstName} ${this.employee()!.lastName}` : 'Former employee'));
  readonly firstName = computed(() => this.employee()?.firstName ?? 'them');
  readonly managerName = computed(() => {
    const id = this.review()?.reviewerId;
    const manager = this.data.hasValue() ? this.data.value().employees.find((e) => e.id === id) : undefined;
    return manager ? `${manager.firstName} ${manager.lastName}` : '';
  });
  readonly isSelf = computed(() => this.review()?.employeeId === this.access.ownId());
  private readonly inScope = computed(() =>
    this.data.hasValue() && !!this.review() && this.access.covers(this.data.value().employees, this.review()!.employeeId));

  readonly stageIndex = computed(() => REVIEW_STAGES.indexOf(this.review()?.stage ?? 'Self review'));

  readonly canEditGoals = computed(() => this.isSelf() || (this.canReview() && this.inScope()));
  readonly canAcknowledge = computed(() => this.isSelf() && this.review()?.stage === 'Shared' && this.cycle()?.status === 'Open');

  canWrite(side: Side): boolean {
    const review = this.review();
    const cycle = this.cycle();
    if (!review || !cycle || cycle.status !== 'Open') return false;
    if (side === 'self') return this.isSelf() && !review.self?.submittedAt;
    return !this.isSelf() && this.canReview() && this.inScope() && managerCanWrite(review, cycle, this.today);
  }

  waitingText(side: Side): string {
    const review = this.review();
    if (side === 'self') {
      return this.isSelf() ? '' : `${this.firstName()} hasn't submitted a self review yet.`;
    }
    if (this.isSelf()) return "Your manager's review appears here once it's shared with you.";
    if (review && !review.self?.submittedAt && this.cycle()) {
      return `Opens once ${this.firstName()} submits a self review, or after ${this.shortDate(this.cycle()!.selfReviewDue)}.`;
    }
    return 'Not shared yet.';
  }

  // ---------- Drafts ----------

  private readonly selfDraft = linkedSignal(() => blank(this.review()?.self));
  private readonly managerDraft = linkedSignal(() => blank(this.review()?.manager));

  draft(side: Side): ReviewDraft {
    return side === 'self' ? this.selfDraft() : this.managerDraft();
  }

  patch(side: Side, changes: Partial<ReviewDraft>) {
    (side === 'self' ? this.selfDraft : this.managerDraft).update((d) => ({ ...d, ...changes }));
  }

  /** Only once something is written, so an empty form doesn't open with an error. */
  problem(side: Side): string | null {
    const draft = this.draft(side);
    if (!draft.rating && !draft.highlights && !draft.growth) return null;
    return reviewPartProblem(draft, true);
  }

  value(event: Event) {
    return (event.target as HTMLTextAreaElement).value;
  }

  shortDate(date?: string) {
    return date ? new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  save(side: Side, submit: boolean) {
    const review = this.review();
    if (!review) return;
    const draft = this.draft(side);
    if (submit && reviewPartProblem(draft, true)) {
      this.error.set(reviewPartProblem(draft, true)!);
      return;
    }
    const request = side === 'self'
      ? this.performance.saveSelf(review.id, draft, submit)
      : this.performance.saveManager(review.id, draft, submit);
    const done = !submit
      ? 'Draft saved. Only you can see it.'
      : side === 'self'
        ? `Submitted. ${this.managerName() || 'HR'} can now write their side.`
        : `Shared with ${this.firstName()}.`;
    this.run(request, done);
  }

  acknowledge() {
    const review = this.review();
    if (review) this.run(this.performance.acknowledge(review.id), 'Acknowledged. Thanks for reading it.');
  }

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

  longDate = formatLongDate;
}
