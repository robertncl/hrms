import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { DEPARTMENTS, LOCATIONS } from 'src/app/infrastructure/types/employee';
import { EMPLOYMENT_TYPES, Job, JobStatus } from 'src/app/infrastructure/types/hiring';
import { EmployeeService } from 'src/app/services/employee.service';
import { HiringService, JobDraft } from 'src/app/services/hiring.service';
import { LEVELS, POSITIONS, jobProblem } from 'src/app/shared/functions/hiring';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { HiringSectionsComponent } from './hiring-sections.component';

const NEW_JOB: JobDraft = {
  title: '', position: 'Developer', level: 'Middle', department: 'Engineering', location: 'London',
  employmentType: 'Permanent', openings: 1, hiringManagerId: 0, description: '', status: 'Open',
};

@Component({
  selector: 'app-jobs',
  template: `
    <div class="page">
      <app-hiring-sections />
      <div class="page-header">
        <div>
          <h1>Jobs</h1>
          <p>{{ summary() }}</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" type="button" [disabled]="!data.hasValue()" (click)="edit()">Add job</button>
        </div>
      </div>

      @if (error()) { <p class="alert alert-error" role="alert">{{ error() }}</p> }

      @if (data.hasValue()) {
        <div class="chips">
          @for (option of filters; track option.label) {
            <button class="chip" type="button" [attr.aria-pressed]="filter() === option.value" (click)="filter.set(option.value)">{{ option.label }}</button>
          }
        </div>
        <div class="rows">
          @for (job of visible(); track job.id) {
            <div class="row-item job-row">
              <div class="row-body">
                <strong>{{ job.title }}</strong>
                <span class="row-note">
                  <span class="badge" [class.badge-info]="job.employmentType === 'Contract'">{{ job.employmentType }}</span>
                  {{ job.department }} · {{ job.location }} · reports to {{ managerName(job.hiringManagerId) }}
                </span>
              </div>
              <div class="numbers">
                <span class="badge" [class.badge-good]="job.status === 'Open'" [class.badge-warning]="job.status === 'On hold'">{{ job.status }}</span>
                <span class="small">{{ job.hiredCount ?? 0 }} of {{ job.openings }} hired</span>
                <a class="small" routerLink="/recruitment/candidates" [queryParams]="{ job: job.id }"
                  [attr.aria-label]="(job.candidateCount ?? 0) + ' in play for ' + job.title">{{ job.candidateCount ?? 0 }} in play</a>
              </div>
              <div class="row-actions">
                @if (job.status === 'Open') {
                  <button class="btn btn-ghost" type="button" [disabled]="busy()" [attr.aria-label]="'Put ' + job.title + ' on hold'" (click)="setStatus(job, 'On hold')">Hold</button>
                } @else if (job.status !== 'Filled') {
                  <button class="btn btn-ghost" type="button" [disabled]="busy()" [attr.aria-label]="'Open ' + job.title" (click)="setStatus(job, 'Open')">Open</button>
                }
                <button class="btn" type="button" [attr.aria-label]="'Edit ' + job.title" (click)="edit(job)">Edit</button>
              </div>
            </div>
          } @empty {
            <p class="empty-state">No jobs here.</p>
          }
        </div>
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Jobs didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading jobs…</p>
      }

      <dialog #dialog closedby="any" aria-labelledby="job-title">
        <h2 id="job-title">{{ editing() ? 'Edit job' : 'Add job' }}</h2>
        <form (submit)="$event.preventDefault(); save()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="j-title">Title</label>
              <input id="j-title" type="text" maxlength="80" [value]="draft().title" (input)="patch({ title: $any($event.target).value })" />
            </div>
            <fieldset class="span-all types">
              <legend>Employment</legend>
              @for (type of types; track type) {
                <label><input type="radio" name="job-type" [checked]="draft().employmentType === type" (change)="patch({ employmentType: type })" /> {{ type }}</label>
              }
            </fieldset>
            <div class="field">
              <label for="j-position">Role</label>
              <select id="j-position" (change)="patch({ position: $any($event.target).value })">
                @for (o of positions; track o) { <option [value]="o" [selected]="draft().position === o">{{ o }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="j-level">Level</label>
              <select id="j-level" (change)="patch({ level: $any($event.target).value })">
                @for (o of levels; track o) { <option [value]="o" [selected]="draft().level === o">{{ o }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="j-department">Department</label>
              <select id="j-department" (change)="patch({ department: $any($event.target).value })">
                @for (o of departments; track o) { <option [value]="o" [selected]="draft().department === o">{{ o }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="j-location">Location</label>
              <select id="j-location" (change)="patch({ location: $any($event.target).value })">
                @for (o of locations; track o) { <option [value]="o" [selected]="draft().location === o">{{ o }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="j-manager">Reports to</label>
              <select id="j-manager" (change)="patch({ hiringManagerId: +$any($event.target).value })">
                <option value="0" [selected]="!draft().hiringManagerId">Choose a person</option>
                @for (p of people(); track p.id) { <option [value]="p.id" [selected]="draft().hiringManagerId === p.id">{{ p.firstName }} {{ p.lastName }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="j-openings">Openings</label>
              <input id="j-openings" type="number" min="1" max="50" [value]="draft().openings" (input)="patch({ openings: +$any($event.target).value })" />
            </div>
            <div class="field span-all">
              <label for="j-status">Status</label>
              <select id="j-status" (change)="patch({ status: $any($event.target).value })">
                @for (o of statuses(); track o) { <option [value]="o" [selected]="draft().status === o">{{ o }}</option> }
              </select>
            </div>
            <div class="field span-all">
              <label for="j-description">Description (optional)</label>
              <textarea id="j-description" rows="3" maxlength="2000" [value]="draft().description" (input)="patch({ description: $any($event.target).value })"></textarea>
            </div>
          </div>
          @if (formError() || (tried() && problem()); as message) { <p class="alert alert-error" role="alert">{{ message }}</p> }
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="dialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy()">{{ editing() ? 'Save' : 'Add job' }}</button>
          </div>
        </form>
      </dialog>
    </div>
  `,
  styles: `
    .job-row { grid-template-columns: minmax(0, 1fr) auto auto; }
    .numbers { display: flex; flex-wrap: wrap; align-items: center; gap: var(--acme-space-3); }
    .row-note .badge { margin-inline-end: var(--acme-space-1); }
    .types { border: 0; margin: 0; padding: 0; display: flex; gap: var(--acme-space-4); flex-wrap: wrap; }
    .types legend { width: 100%; margin-bottom: var(--acme-space-2); font-size: var(--acme-text-sm); font-weight: 600; }
    .types label { display: flex; align-items: center; gap: var(--acme-space-2); }
    @media (max-width: 860px) { .job-row { grid-template-columns: minmax(0, 1fr); } }
  `,
  imports: [RouterLink, HiringSectionsComponent],
})
export class JobsComponent {
  private readonly hiring = inject(HiringService);
  private readonly employees = inject(EmployeeService);
  readonly types = EMPLOYMENT_TYPES;
  readonly positions = POSITIONS;
  readonly levels = LEVELS;
  readonly departments = DEPARTMENTS;
  readonly locations = LOCATIONS;
  readonly filters = [{ label: 'Hiring now', value: 'live' }, { label: 'Filled and closed', value: 'done' }] as const;

  readonly data = rxResource({ stream: () => forkJoin({ jobs: this.hiring.getJobs(), people: this.employees.getEmployees() }) });
  private readonly jobs = computed(() => (this.data.hasValue() ? this.data.value().jobs : []));
  readonly people = computed(() =>
    (this.data.hasValue() ? [...this.data.value().people] : []).sort((a, b) => a.firstName.localeCompare(b.firstName)));

  readonly filter = signal<'live' | 'done'>('live');
  readonly visible = computed(() =>
    this.jobs().filter((job) => (job.status === 'Filled' || job.status === 'Closed') === (this.filter() === 'done')));
  readonly summary = computed(() => {
    const open = this.jobs().filter((j) => j.status === 'Open');
    if (!open.length) return 'Nothing open right now.';
    const seats = open.reduce((sum, j) => sum + Math.max(0, j.openings - (j.hiredCount ?? 0)), 0);
    return `${open.length} open ${open.length === 1 ? 'job' : 'jobs'}, ${seats} ${seats === 1 ? 'person' : 'people'} to hire.`;
  });

  managerName(id: number) {
    const person = this.people().find((p) => p.id === id);
    return person ? `${person.firstName} ${person.lastName}` : 'someone who has left';
  }

  readonly busy = signal(false);
  readonly error = signal('');
  readonly formError = signal('');
  readonly tried = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly editing = signal<Job | null>(null);
  readonly draft = signal<JobDraft>(NEW_JOB);
  readonly problem = computed(() => jobProblem(this.draft(), this.people()));
  /** Filled happens by itself when the last person joins; it's only listed for a job already there. */
  readonly statuses = computed<JobStatus[]>(() => {
    const editing = this.editing();
    if (!editing) return ['Open', 'Draft'];
    return editing.status === 'Filled' ? ['Filled', 'Open', 'Closed'] : ['Draft', 'Open', 'On hold', 'Closed'];
  });

  patch(changes: Partial<JobDraft>) {
    this.formError.set('');
    this.draft.update((draft) => ({ ...draft, ...changes }));
  }

  edit(job?: Job) {
    this.editing.set(job ?? null);
    this.tried.set(false);
    this.formError.set('');
    this.draft.set(job
      ? { title: job.title, position: job.position, level: job.level, department: job.department, location: job.location, employmentType: job.employmentType, openings: job.openings, hiringManagerId: job.hiringManagerId, description: job.description ?? '', status: job.status }
      : NEW_JOB);
    const dialog = this.dialog().nativeElement;
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  save() {
    this.tried.set(true);
    if (this.problem()) return;
    const editing = this.editing();
    this.busy.set(true);
    (editing ? this.hiring.updateJob(editing.id, this.draft()) : this.hiring.addJob(this.draft())).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialog().nativeElement.close();
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.formError.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }

  setStatus(job: Job, status: JobStatus) {
    this.busy.set(true);
    this.error.set('');
    this.hiring.updateJob(job.id, { status }).subscribe({
      next: () => {
        this.busy.set(false);
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }
}
