import { Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { GOAL_STATUSES, Goal, GoalStatus } from 'src/app/infrastructure/types/performance';
import { PerformanceService } from 'src/app/services/performance.service';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { addMonths, toIsoDate } from 'src/app/shared/functions/dates';
import { goalProblem } from 'src/app/shared/functions/performance';

type GoalForm = { title: string; description: string; dueDate: string; progress: number | null; status: GoalStatus };

/**
 * One person's goals: progress, status and due date, with add, edit and
 * remove when the viewer may change them (the person, their reviewers, HR).
 */
@Component({
  selector: 'app-goal-list',
  template: `
    @if (error()) {
      <p class="alert alert-error" role="alert">{{ error() }}</p>
    }
    @if (sorted().length) {
      <ul class="goals" role="list">
        @for (goal of sorted(); track goal.id) {
          <li class="goal">
            <div class="goal-head">
              <strong>{{ goal.title }}</strong>
              <span class="badge" [class.badge-good]="goal.status === 'Done'" [class.badge-warning]="goal.status === 'At risk'"
                [class.badge-critical]="goal.status === 'Off track'">{{ goal.status }}</span>
            </div>
            @if (goal.description) {
              <p class="muted small">{{ goal.description }}</p>
            }
            <app-progress-meter [value]="goal.progress" [label]="goal.title + ' progress'" />
            <div class="goal-foot">
              <span class="muted small" [class.is-late]="isLate(goal)">
                {{ isLate(goal) ? 'Was due' : 'Due' }} {{ shortDate(goal.dueDate) }}
                @if (goal.updatedBy) { · updated by {{ goal.updatedBy }} }
              </span>
              @if (canEdit()) {
                <button class="btn btn-sm btn-ghost" type="button" (click)="openEdit(goal)">
                  Update<span class="visually-hidden"> “{{ goal.title }}”</span>
                </button>
              }
            </div>
          </li>
        }
      </ul>
    } @else {
      <p class="empty-state">{{ emptyText() }}</p>
    }
    @if (canEdit()) {
      <button class="btn btn-sm add" type="button" (click)="openNew()">Add a goal</button>
    }

    <dialog #goalDialog closedby="any" aria-labelledby="goal-dialog-title" class="wide">
      <h2 id="goal-dialog-title">{{ editing() ? 'Update goal' : 'New goal' }}</h2>
      <form (submit)="$event.preventDefault(); save()" novalidate>
        <div class="form-grid">
          <div class="field span-all">
            <label for="goal-title">Goal</label>
            <input id="goal-title" type="text" maxlength="140" [value]="form().title" (input)="patch({ title: value($event) })" />
          </div>
          <div class="field span-all">
            <label for="goal-description">How you'll know it's done <span class="acme-label__optional">(optional)</span></label>
            <textarea id="goal-description" rows="2" maxlength="2000" [value]="form().description"
              (input)="patch({ description: value($event) })"></textarea>
          </div>
          <div class="field">
            <label for="goal-due">Due</label>
            <input id="goal-due" type="date" [value]="form().dueDate" (input)="patch({ dueDate: value($event) })" />
          </div>
          <div class="field">
            <label for="goal-status">Status</label>
            <select id="goal-status" (change)="patch({ status: $any(value($event)) })">
              @for (status of statuses; track status) {
                <option [value]="status" [selected]="status === form().status">{{ status }}</option>
              }
            </select>
          </div>
          <div class="field span-all">
            <label for="goal-progress">Progress: {{ form().progress ?? 0 }}%</label>
            <input id="goal-progress" type="range" min="0" max="100" step="5" [value]="form().progress ?? 0"
              (input)="patch({ progress: +value($event) })" />
          </div>
          @if (problem(); as problem) {
            <p class="span-all problem" role="status">{{ problem }}</p>
          }
        </div>
        <div class="dialog-actions">
          @if (editing()) {
            <button class="btn btn-quiet-danger push-left" type="button" [disabled]="busy()" (click)="remove()">Remove goal</button>
          }
          <button class="btn" type="button" (click)="goalDialog.close()">Cancel</button>
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !!problem()">{{ editing() ? 'Save' : 'Add goal' }}</button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    :host { display: grid; gap: var(--acme-space-3); }
    .goals { list-style: none; margin: 0; padding: 0; display: grid; }
    .goal { display: grid; gap: var(--acme-space-2); padding: var(--acme-space-3) 0; border-top: 1px solid var(--acme-color-border); }
    .goal:first-child { border-top: 0; padding-top: 0; }
    .goal p { margin: 0; }
    .goal-head, .goal-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--acme-space-2); flex-wrap: wrap; }
    .is-late { color: var(--acme-color-danger); }
    .add { justify-self: start; }
    .problem { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
    .push-left { margin-inline-end: auto; }
    input[type='range'] { width: 100%; }
  `,
  imports: [ProgressMeterComponent],
})
export class GoalListComponent {
  goals = input.required<Goal[]>();
  /** Whose goals these are: new goals are theirs. */
  employeeId = input.required<number>();
  canEdit = input(false);
  emptyText = input('No goals yet.');
  /** After any change, so the parent can reload. */
  changed = output<void>();

  private readonly performance = inject(PerformanceService);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('goalDialog');
  readonly statuses = GOAL_STATUSES;
  private readonly today = toIsoDate(new Date());

  readonly busy = signal(false);
  readonly error = signal('');
  readonly editing = signal<Goal | null>(null);
  readonly form = signal<GoalForm>({ title: '', description: '', dueDate: '', progress: 0, status: 'On track' });

  /** Open goals first, soonest due; done ones last. */
  readonly sorted = computed(() =>
    [...this.goals()].sort((a, b) => Number(a.status === 'Done') - Number(b.status === 'Done') || a.dueDate.localeCompare(b.dueDate)),
  );

  readonly problem = computed(() => {
    const form = this.form();
    if (!form.title.trim() && !this.editing()) return null;
    return goalProblem({ ...form, description: form.description || undefined });
  });

  isLate(goal: Goal) {
    return goal.status !== 'Done' && goal.dueDate < this.today;
  }

  shortDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  patch(changes: Partial<GoalForm>) {
    this.form.update((form) => ({ ...form, ...changes }));
  }

  openNew() {
    this.editing.set(null);
    this.form.set({ title: '', description: '', dueDate: addMonths(this.today, 3), progress: 0, status: 'On track' });
    this.open();
  }

  openEdit(goal: Goal) {
    this.editing.set(goal);
    this.form.set({ title: goal.title, description: goal.description ?? '', dueDate: goal.dueDate, progress: goal.progress, status: goal.status });
    this.open();
  }

  save() {
    const form = this.form();
    if (goalProblem({ ...form, description: form.description || undefined })) return;
    const goal = {
      title: form.title.trim(),
      dueDate: form.dueDate,
      progress: form.progress ?? 0,
      status: form.status,
      ...(form.description.trim() ? { description: form.description.trim() } : {}),
    };
    const editing = this.editing();
    this.run(editing ? this.performance.updateGoal(editing.id, goal) : this.performance.addGoal({ ...goal, employeeId: this.employeeId() }));
  }

  remove() {
    const editing = this.editing();
    if (editing) this.run(this.performance.deleteGoal(editing.id));
  }

  private open() {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog) return;
    this.error.set('');
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  private run(action: Observable<unknown>) {
    this.busy.set(true);
    this.error.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.dialog()?.nativeElement.close();
        this.changed.emit();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.dialog()?.nativeElement.close();
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }
}
