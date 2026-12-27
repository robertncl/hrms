import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin, map, switchMap } from 'rxjs';
import { JourneyTask, TASK_OWNERS, TaskOwner } from 'src/app/infrastructure/types/journey';
import { EmployeeService } from 'src/app/services/employee.service';
import { JourneyService } from 'src/app/services/journey.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { PHASES, isOverdue, journeyDateLabel, journeyProgress, offsetDate, phaseOf, taskProblem } from 'src/app/shared/functions/journeys';
import { canDoTask, ownerLabel } from './journeys';

@Component({
  selector: 'app-journey',
  template: `
    <div class="page narrow">
      @if (data.hasValue()) {
        @let journey = data.value().journey;
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a routerLink="/journeys">Onboarding</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{{ name() }}</span>
        </nav>

        <div class="page-header">
          <div>
            <h1>{{ isSelf() ? 'Your ' + journey.kind.toLowerCase() : name() + "'s " + journey.kind.toLowerCase() }}</h1>
            <p>
              {{ dateLabel() }}
              @if (journey.status !== 'Active') { · {{ journey.status }} }
              @if (journey.startedBy) { · set up by {{ journey.startedBy }} }
            </p>
          </div>
          <div class="page-actions">
            <a class="btn" [routerLink]="['/employees/details', journey.employeeId]">Profile</a>
            @if (runsJourneys() && journey.status === 'Active') {
              <button class="btn btn-quiet-danger" type="button" [disabled]="busy()" (click)="cancel()">Cancel {{ journey.kind.toLowerCase() }}</button>
            }
          </div>
        </div>

        @if (error()) {
          <p class="alert alert-error" role="alert">{{ error() }}</p>
        }

        <section class="card" aria-label="Progress">
          <app-progress-meter [value]="progress().percent" [label]="journey.kind + ' progress'" />
          <p class="small">
            {{ progress().done }} of {{ progress().total }} tasks done.
            @if (progress().next; as next) {
              Next: {{ next.title }}, {{ dueLabel(next) }}.
            }
          </p>
        </section>

        @for (group of groups(); track group.phase) {
          <section class="card flush" [attr.aria-labelledby]="'phase-' + $index">
            <div class="card-header"><h2 [id]="'phase-' + $index">{{ group.phase }}</h2></div>
            <ul class="tasks" role="list">
              @for (task of group.tasks; track task.id) {
                <li [class.is-done]="!!task.doneAt">
                  <input type="checkbox" [id]="'task-' + task.id" [checked]="!!task.doneAt"
                    [disabled]="busy() || !mayDo(task) || journey.status === 'Cancelled'" (change)="toggle(task, $any($event.target).checked)" />
                  <label [for]="'task-' + task.id">
                    <span class="title">{{ task.title }}</span>
                    <span class="muted small">
                      <span class="badge">{{ owner(task) }}</span>
                      @if (task.doneAt) {
                        Done {{ shortDate(task.doneAt) }}{{ task.doneBy ? ' by ' + task.doneBy : '' }}
                      } @else {
                        <span [class.late]="late(task)">{{ capital(dueLabel(task)) }}</span>
                      }
                    </span>
                  </label>
                </li>
              }
            </ul>
          </section>
        }

        @if (runsJourneys() && journey.status !== 'Cancelled') {
          <section class="card" aria-labelledby="add-title">
            <h2 id="add-title">Add a task</h2>
            <form class="add" (submit)="$event.preventDefault(); addTask()" novalidate>
              <div class="field grow">
                <label for="task-title">Task</label>
                <input id="task-title" type="text" maxlength="140" [value]="draft().title" (input)="patchDraft({ title: $any($event.target).value })" />
              </div>
              <div class="field">
                <label for="task-owner">Who</label>
                <select id="task-owner" (change)="patchDraft({ owner: $any($event.target).value })">
                  @for (o of owners; track o) {
                    <option [value]="o" [selected]="draft().owner === o">{{ o === 'Employee' ? firstName() : o }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label for="task-due">Due</label>
                <input id="task-due" type="date" [value]="draft().dueDate" (input)="patchDraft({ dueDate: $any($event.target).value })" />
              </div>
              <button class="btn" type="submit" [disabled]="busy() || !!draftProblem()">Add task</button>
            </form>
            @if (draft().title && draftProblem(); as problem) {
              <p class="problem" role="status">{{ problem }}</p>
            }
          </section>
        }
      } @else if (data.error()) {
        <section class="card empty-state">
          <h1>Not found</h1>
          <p>It may be someone else's, or it was removed. <a routerLink="/journeys">Back to Onboarding</a></p>
        </section>
      } @else {
        <p class="loading">Loading…</p>
      }
    </div>
  `,
  styles: `
    .card > p { margin: var(--acme-space-2) 0 0; }
    .tasks { list-style: none; margin: 0; padding: 0; }
    .tasks li {
      display: flex; gap: var(--acme-space-3); align-items: flex-start;
      padding: var(--acme-space-3) var(--acme-space-5); border-top: 1px solid var(--acme-color-border);
    }
    .tasks input { margin-top: 0.3rem; width: 1.1rem; height: 1.1rem; flex: none; }
    /* A fingertip needs 24px. */
    @media (pointer: coarse) { .tasks input { margin-top: 0; width: 1.5rem; height: 1.5rem; } }
    .tasks label { display: grid; gap: 2px; min-width: 0; cursor: pointer; }
    .tasks input:disabled + label { cursor: default; }
    .tasks li.is-done .title { text-decoration: line-through; color: var(--acme-color-text-muted); }
    .tasks .badge { margin-inline-end: var(--acme-space-1); }
    .late { color: var(--acme-color-danger); }
    .add { display: flex; gap: var(--acme-space-3); align-items: flex-end; flex-wrap: wrap; }
    .add .grow { flex: 1 1 16rem; }
    .problem { margin: var(--acme-space-2) 0 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
  `,
  imports: [RouterLink, ProgressMeterComponent],
})
export class JourneyComponent {
  /** Route parameter. */
  id = input.required<string>();

  private readonly journeysApi = inject(JourneyService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  readonly runsJourneys = inject(PermissionsService).can('ManageJourneys');
  readonly owners = TASK_OWNERS;
  private readonly today = toIsoDate(new Date());

  readonly data = rxResource({
    params: () => Number(this.id()),
    stream: ({ params: id }) =>
      this.journeysApi.getJourney(id).pipe(
        switchMap((journey) =>
          forkJoin({ employees: this.employeeService.getEmployees(), tasks: this.journeysApi.getTasks({ journeyId: id }) })
            .pipe(map((rest) => ({ journey, ...rest })))),
      ),
  });

  private readonly person = computed(() => {
    if (!this.data.hasValue()) return undefined;
    const { employees, journey } = this.data.value();
    return employees.find((e) => e.id === journey.employeeId);
  });
  readonly name = computed(() => (this.person() ? `${this.person()!.firstName} ${this.person()!.lastName}` : 'Former employee'));
  readonly firstName = computed(() => this.person()?.firstName ?? 'Them');
  readonly isSelf = computed(() => this.data.hasValue() && this.data.value().journey.employeeId === this.access.ownId());
  readonly dateLabel = computed(() => (this.data.hasValue() ? journeyDateLabel(this.data.value().journey, this.today) : ''));
  private readonly tasks = computed(() => (this.data.hasValue() ? this.data.value().tasks : []));
  readonly progress = computed(() => journeyProgress(this.tasks()));

  /** Tasks by phase, in the order they happen. */
  readonly groups = computed(() => {
    if (!this.data.hasValue()) return [];
    const { kind, date } = this.data.value().journey;
    const sorted = [...this.tasks()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
    return PHASES[kind]
      .map((phase) => ({ phase, tasks: sorted.filter((t) => phaseOf(kind, date, t.dueDate) === phase) }))
      .filter((group) => group.tasks.length);
  });

  mayDo(task: JourneyTask) {
    return this.data.hasValue() && canDoTask(task, { runsJourneys: this.runsJourneys(), employeeId: this.access.ownId() }, this.data.value().employees);
  }

  owner(task: JourneyTask) {
    return ownerLabel(task, this.firstName(), this.access.ownId());
  }

  late(task: JourneyTask) {
    return isOverdue(task, this.today);
  }

  shortDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  capital(text: string) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  dueLabel(task: JourneyTask) {
    if (task.dueDate === this.today) return 'due today';
    return `${this.late(task) ? 'was due' : 'due'} ${this.shortDate(task.dueDate)}`;
  }

  readonly busy = signal(false);
  readonly error = signal('');

  toggle(task: JourneyTask, done: boolean) {
    this.run(this.journeysApi.setDone(task.id, done));
  }

  cancel() {
    if (this.data.hasValue()) this.run(this.journeysApi.cancelJourney(this.data.value().journey.id));
  }

  // ---------- Add a task ----------

  readonly draft = signal<{ title: string; owner: TaskOwner; dueDate: string }>({ title: '', owner: 'HR', dueDate: offsetDate(toIsoDate(new Date()), 7) });
  readonly draftProblem = computed(() => taskProblem(this.draft()));

  patchDraft(changes: Partial<ReturnType<typeof this.draft>>) {
    this.draft.update((d) => ({ ...d, ...changes }));
  }

  addTask() {
    if (!this.data.hasValue() || this.draftProblem()) return;
    const { title, owner, dueDate } = this.draft();
    this.run(this.journeysApi.addTask({ journeyId: this.data.value().journey.id, title: title.trim(), owner, dueDate }), () =>
      this.draft.set({ title: '', owner, dueDate }));
  }

  private run(action: Observable<unknown>, after?: () => void) {
    this.busy.set(true);
    this.error.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        after?.();
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
        // Put the checkbox back the way the API has it.
        this.data.reload();
      },
    });
  }
}
