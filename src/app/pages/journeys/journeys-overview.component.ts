import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { JourneyKind } from 'src/app/infrastructure/types/journey';
import { EmployeeService } from 'src/app/services/employee.service';
import { JourneyService } from 'src/app/services/journey.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { PeopleSectionsComponent } from 'src/app/shared/components/people-sections.component';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { isOverdue, journeyDateLabel, journeyProblem, journeyProgress, offsetDate } from 'src/app/shared/functions/journeys';
import { canDoTask } from './journeys';

type Tab = 'Active' | 'Completed';

@Component({
  selector: 'app-journeys-overview',
  template: `
    <div class="page">
      <app-people-sections />
      <div class="page-header">
        <div>
          <h1>Onboarding</h1>
          <p>{{ summary() }}</p>
        </div>
        @if (runsJourneys()) {
          <div class="page-actions">
            <button class="btn btn-primary" type="button" (click)="openStart()">Start onboarding or offboarding</button>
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
        <div class="tabs" role="tablist" aria-label="Journeys">
          @for (t of tabs; track t) {
            <button class="tab" type="button" role="tab" [attr.aria-selected]="tab() === t" (click)="tab.set(t)">
              {{ t === 'Active' ? 'Under way' : 'Done' }} <span class="tab-count">{{ counts()[t] }}</span>
            </button>
          }
        </div>

        @if (visible().length) {
          <div class="rows">
            @for (row of visible(); track row.journey.id) {
              <div class="row-item journey-row">
                <app-avatar [name]="row.name" size="2.25rem" />
                <div class="row-body">
                  <a [routerLink]="['/journeys', row.journey.id]">{{ row.name }}</a>
                  <span class="row-note">
                    <span class="badge" [class.badge-info]="row.journey.kind === 'Offboarding'">{{ row.journey.kind }}</span>
                    {{ row.dateLabel }}
                  </span>
                </div>
                <div class="progress">
                  <app-progress-meter [value]="row.progress.percent" [label]="row.name + ' ' + row.journey.kind.toLowerCase() + ' progress'" />
                  <span class="muted small">
                    {{ row.progress.done }} of {{ row.progress.total }} done
                    @if (row.overdue) { · <span class="late">{{ row.overdue }} overdue</span> }
                    @if (row.mine) { · {{ row.mine }} for you }
                  </span>
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="empty-state">{{ tab() === 'Active' ? 'Nobody is joining or leaving right now.' : 'Nothing finished yet.' }}</p>
        }
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Onboarding didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading…</p>
      }

      <dialog #startDialog closedby="any" aria-labelledby="start-title">
        <h2 id="start-title">Start onboarding or offboarding</h2>
        <p>The checklist comes from the template, with each task due relative to the day you pick. People added to People with a start date get onboarding by themselves.</p>
        <form (submit)="$event.preventDefault(); start()" novalidate>
          <div class="form-grid">
            <fieldset class="field span-all kinds">
              <legend class="label">Kind</legend>
              @for (kind of kinds; track kind) {
                <label><input type="radio" name="journey-kind" [value]="kind" [checked]="form().kind === kind" (change)="setKind(kind)" /> {{ kind }}</label>
              }
            </fieldset>
            <div class="field span-all">
              <label for="journey-person">Person</label>
              <select id="journey-person" (change)="patch({ employeeId: +$any($event.target).value || null })">
                <option value="" [selected]="form().employeeId === null">Choose a person</option>
                @for (person of people(); track person.id) {
                  <option [value]="person.id" [selected]="form().employeeId === person.id">{{ person.firstName }} {{ person.lastName }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="journey-date">{{ form().kind === 'Onboarding' ? 'First day' : 'Last day' }}</label>
              <input id="journey-date" type="date" [value]="form().date" (input)="patch({ date: $any($event.target).value })" />
            </div>
            @if (problem(); as problem) {
              <p class="span-all problem" role="status">{{ problem }}</p>
            }
          </div>
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="startDialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy() || !!problem() || form().employeeId === null">Start {{ form().kind.toLowerCase() }}</button>
          </div>
        </form>
      </dialog>
    </div>
  `,
  styles: `
    .journey-row { grid-template-columns: 36px minmax(0, 1fr) minmax(12rem, 18rem); }
    .journey-row .row-body a { font-weight: 600; color: var(--acme-color-text); text-decoration: none; }
    .journey-row .row-body a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .row-note .badge { margin-inline-end: var(--acme-space-1); }
    .progress { display: grid; gap: 2px; }
    .late { color: var(--acme-color-danger); }
    .kinds { border: 0; margin: 0; padding: 0; display: flex; gap: var(--acme-space-4); flex-wrap: wrap; }
    .kinds legend { width: 100%; margin-bottom: var(--acme-space-2); }
    .kinds label { display: flex; align-items: center; gap: var(--acme-space-2); }
    .problem { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
    @media (max-width: 640px) {
      .journey-row { grid-template-columns: 36px minmax(0, 1fr); }
      .progress { grid-column: 2; }
    }
  `,
  imports: [RouterLink, AvatarComponent, PeopleSectionsComponent, ProgressMeterComponent],
})
export class JourneysOverviewComponent {
  private readonly journeysApi = inject(JourneyService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  readonly runsJourneys = inject(PermissionsService).can('ManageJourneys');
  readonly tabs: Tab[] = ['Active', 'Completed'];
  readonly kinds: JourneyKind[] = ['Onboarding', 'Offboarding'];
  private readonly today = toIsoDate(new Date());

  readonly tab = signal<Tab>('Active');

  readonly data = rxResource({
    stream: () =>
      forkJoin({
        employees: this.employeeService.getEmployees(),
        journeys: this.journeysApi.getJourneys(),
        tasks: this.journeysApi.getTasks(),
      }),
  });
  private readonly loaded = computed(() => (this.data.hasValue() ? this.data.value() : { employees: [], journeys: [], tasks: [] }));
  readonly people = computed(() => [...this.loaded().employees].sort((a, b) => a.firstName.localeCompare(b.firstName)));

  readonly rows = computed(() => {
    const { employees, journeys, tasks } = this.loaded();
    const viewer = { runsJourneys: this.runsJourneys(), employeeId: this.access.ownId() };
    return journeys
      .filter((j) => j.status !== 'Cancelled')
      .map((journey) => {
        const own = tasks.filter((t) => t.journeyId === journey.id);
        const person = employees.find((e) => e.id === journey.employeeId);
        return {
          journey,
          name: person ? `${person.firstName} ${person.lastName}` : `Employee #${journey.employeeId}`,
          dateLabel: journeyDateLabel(journey, this.today),
          progress: journeyProgress(own),
          overdue: own.filter((t) => isOverdue(t, this.today)).length,
          mine: own.filter((t) => !t.doneAt && canDoTask(t, viewer, employees) && (viewer.runsJourneys ? t.owner === 'HR' : true)).length,
        };
      })
      // Soonest first: a start date coming up matters more than one long past.
      .sort((a, b) => a.journey.date.localeCompare(b.journey.date));
  });

  readonly counts = computed(() => ({
    Active: this.rows().filter((r) => r.journey.status === 'Active').length,
    Completed: this.rows().filter((r) => r.journey.status === 'Completed').length,
  }));
  readonly visible = computed(() => this.rows().filter((r) => r.journey.status === this.tab()));

  readonly summary = computed(() => {
    const active = this.rows().filter((r) => r.journey.status === 'Active');
    if (!active.length) return 'Checklists for people joining and leaving.';
    const joining = active.filter((r) => r.journey.kind === 'Onboarding').length;
    const leaving = active.length - joining;
    const parts = [joining && `${joining} joining`, leaving && `${leaving} leaving`].filter(Boolean);
    return `${parts.join(', ')}. Each has a checklist for HR, their manager and themselves.`;
  });

  // ---------- Start ----------

  private readonly startDialog = viewChild<ElementRef<HTMLDialogElement>>('startDialog');
  readonly form = signal<{ kind: JourneyKind; employeeId: number | null; date: string }>({ kind: 'Offboarding', employeeId: null, date: '' });
  readonly problem = computed(() => journeyProblem(this.form()));

  patch(changes: Partial<ReturnType<typeof this.form>>) {
    this.form.update((form) => ({ ...form, ...changes }));
  }

  setKind(kind: JourneyKind) {
    this.patch({ kind, date: offsetDate(this.today, kind === 'Onboarding' ? 14 : 28) });
  }

  openStart() {
    this.form.set({ kind: 'Offboarding', employeeId: null, date: offsetDate(this.today, 28) });
    const dialog = this.startDialog()?.nativeElement;
    if (!dialog) return;
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  start() {
    const { kind, employeeId, date } = this.form();
    if (employeeId === null || this.problem()) return;
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    this.journeysApi.startJourney({ employeeId, kind, date }).subscribe({
      next: () => {
        this.busy.set(false);
        this.startDialog()?.nativeElement.close();
        const person = this.loaded().employees.find((e) => e.id === employeeId);
        this.saved.set(`Started ${kind.toLowerCase()} for ${person?.firstName ?? 'them'}.`);
        this.tab.set('Active');
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.startDialog()?.nativeElement.close();
        this.error.set(error.error?.message ?? "That didn't start. Try again.");
      },
    });
  }
}
