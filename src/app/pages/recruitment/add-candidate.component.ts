import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { CANDIDATE_SOURCES, CandidateSource } from 'src/app/infrastructure/types/candidate';
import { CandidateService, NewCandidate } from 'src/app/services/candidate.service';
import { HiringService } from 'src/app/services/hiring.service';
import { LEVELS, candidateProblem } from 'src/app/shared/functions/hiring';

type Draft = { firstName: string; lastName: string; email: string; phone: string; source: CandidateSource | '' };

@Component({
  selector: 'app-add-candidate',
  template: `
    <div class="page narrow">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a routerLink="/recruitment/candidates">Hiring</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Add a candidate</span>
      </nav>
      <div class="page-header">
        <div>
          <h1>Add a candidate</h1>
          <p>They start at CV screening for the job you pick.</p>
        </div>
      </div>

      @if (jobs.error()) {
        <p class="alert alert-error" role="alert">Jobs didn't load. Reload the page to try again.</p>
      } @else if (jobs.hasValue() && !open().length) {
        <p class="empty-state">No job is open for applications. <a routerLink="/recruitment/jobs">Open one first</a></p>
      } @else {
        <form class="card" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="c-job">Job</label>
              <select id="c-job" (change)="jobId.set(+$any($event.target).value || null)">
                <option value="" [selected]="jobId() === null">Choose a job</option>
                @for (job of open(); track job.id) {
                  <option [value]="job.id" [selected]="jobId() === job.id">{{ job.title }} · {{ job.location }} · {{ job.employmentType.toLowerCase() }}</option>
                }
              </select>
            </div>
            <div class="field">
              <label for="c-first">First name</label>
              <input id="c-first" type="text" maxlength="80" autocomplete="off" [value]="draft().firstName" (input)="patch({ firstName: $any($event.target).value })" />
            </div>
            <div class="field">
              <label for="c-last">Last name</label>
              <input id="c-last" type="text" maxlength="80" autocomplete="off" [value]="draft().lastName" (input)="patch({ lastName: $any($event.target).value })" />
            </div>
            <div class="field">
              <label for="c-email">Email</label>
              <input id="c-email" type="email" autocomplete="off" [value]="draft().email" (input)="patch({ email: $any($event.target).value })" />
            </div>
            <div class="field">
              <label for="c-phone">Phone (optional)</label>
              <input id="c-phone" type="tel" autocomplete="off" [value]="draft().phone" (input)="patch({ phone: $any($event.target).value })" />
            </div>
            <div class="field">
              <label for="c-level">Level</label>
              <select id="c-level" (change)="level.set($any($event.target).value)">
                @for (option of levels; track option) {
                  <option [value]="option" [selected]="level() === option">{{ option }}</option>
                }
              </select>
            </div>
            <div class="field">
              <label for="c-source">Where they came from (optional)</label>
              <select id="c-source" (change)="patch({ source: $any($event.target).value })">
                <option value="" [selected]="!draft().source">Not recorded</option>
                @for (source of sources; track source) {
                  <option [value]="source" [selected]="draft().source === source">{{ source }}</option>
                }
              </select>
            </div>
          </div>
          @if (error() || (tried() && problem()); as message) {
            <p class="alert alert-error" role="alert">{{ message }}</p>
          }
          <div class="dialog-actions">
            <a class="btn" routerLink="/recruitment/candidates">Cancel</a>
            <button class="btn btn-primary" type="submit" [disabled]="busy()">Add candidate</button>
          </div>
        </form>
      }
    </div>
  `,
  styles: `form { display: grid; gap: var(--acme-space-4); }`,
  imports: [RouterLink],
})
export class AddCandidateComponent {
  private readonly candidates = inject(CandidateService);
  private readonly hiring = inject(HiringService);
  private readonly router = inject(Router);
  readonly sources = CANDIDATE_SOURCES;
  readonly levels = LEVELS;

  /** `?job=` picks the job to start with. */
  job = input<string>();
  readonly jobs = rxResource({ stream: () => this.hiring.getJobs() });
  readonly open = computed(() => (this.jobs.hasValue() ? this.jobs.value().filter((j) => j.status === 'Open') : []));
  readonly jobId = linkedSignal<number | null>(() => Number(this.job()) || null);
  private readonly chosen = computed(() => this.open().find((j) => j.id === this.jobId()));
  /** Follows the job until changed. */
  readonly level = linkedSignal<string>(() => this.chosen()?.level ?? 'Middle');

  readonly draft = signal<Draft>({ firstName: '', lastName: '', email: '', phone: '', source: '' });
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');

  private readonly candidate = computed(() => {
    const { firstName, lastName, email, phone, source } = this.draft();
    return {
      firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}), ...(source ? { source } : {}),
      position: this.chosen()?.position ?? '', level: this.level(), jobId: this.jobId(),
    };
  });
  readonly problem = computed(() =>
    this.chosen() ? candidateProblem({ ...this.candidate(), status: 'CV evaluation' }, []) : 'Choose the job they are applying for.');

  patch(changes: Partial<Draft>) {
    this.error.set('');
    this.draft.update((draft) => ({ ...draft, ...changes }));
  }

  save() {
    this.tried.set(true);
    if (this.problem()) return;
    this.busy.set(true);
    this.error.set('');
    this.candidates.addCandidate(this.candidate() as NewCandidate).subscribe({
      next: (saved) => this.router.navigate(['/recruitment/candidates', saved.id]),
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }
}
