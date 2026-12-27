import { DatePipe } from '@angular/common';
import { Component, ElementRef, computed, inject, input, linkedSignal, signal, viewChildren } from '@angular/core';
import { loadable } from 'src/app/shared/functions/loadable';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { Candidate } from 'src/app/infrastructure/types/candidate';
import { CandidateService } from 'src/app/services/candidate.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { StatusIconComponent } from 'src/app/shared/components/status-icon.component';
import { tabKeyTarget } from 'src/app/shared/functions/tab-keys';
import { candidateStage, candidateTone } from 'src/app/shared/functions/status-badge';
import { EMPLOYMENT_TYPES } from 'src/app/infrastructure/types/hiring';
import { HiringSectionsComponent } from './hiring-sections.component';
import { buildBoard } from './hiring-board';

const ROLES = ['Developer', 'Designer', 'QA', 'Manager'];

@Component({
  selector: 'app-candidates-list',
  template: `
    <div class="page">
      <app-hiring-sections />
      <div class="page-header">
        <div>
          <h1>Hiring</h1>
          <p>{{ summary() }}</p>
        </div>
        <div class="page-actions">
          <a class="btn btn-primary" routerLink="/recruitment/candidates/new">Add candidate</a>
        </div>
      </div>

      <div class="filter-stack">
        <div class="tabs" role="tablist" aria-label="Candidate views">
          @for (tab of views; track tab.id; let i = $index) {
            <button #viewTab class="tab" type="button" role="tab" [id]="'hiring-tab-' + tab.id"
              aria-controls="hiring-panel" [attr.aria-selected]="view() === tab.id"
              [tabIndex]="view() === tab.id ? 0 : -1"
              (click)="view.set(tab.id)" (keydown)="onTabKey($event, i)">{{ tab.label }}</button>
          }
        </div>
        <div class="filter-row" role="search" aria-label="Filter candidates">
          <div class="field grow">
            <label for="candidate-search">Search</label>
            <input id="candidate-search" type="search" placeholder="Candidate name"
              [value]="search()" (input)="search.set($any($event.target).value)" />
          </div>
          <div class="field">
            <label for="candidate-role">Role</label>
            <select id="candidate-role" (change)="roleFilter.set($any($event.target).value)">
              <option value="" [selected]="!roleFilter()">All roles</option>
              @for (role of roles; track role) {
                <option [value]="role" [selected]="role === roleFilter()">{{ role }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="candidate-type">Employment</label>
            <select id="candidate-type" (change)="typeFilter.set($any($event.target).value)">
              <option value="" [selected]="!typeFilter()">Permanent and contract</option>
              @for (type of types; track type) {
                <option [value]="type" [selected]="typeFilter() === type">{{ type }} only</option>
              }
            </select>
          </div>
          @if (view() === 'list' && rejectedCount()) {
            <label class="acme-switch">
              <input type="checkbox" role="switch" [checked]="showRejected()" (change)="showRejected.set($any($event.target).checked)" />
              <span>Show {{ rejectedCount() }} rejected</span>
            </label>
          }
        </div>
      </div>

      @if (jobFilter() && jobName(); as job) {
        <p class="small">Showing {{ job }} only. <a routerLink="/recruitment/candidates">Show every job</a></p>
      }

      <div id="hiring-panel" role="tabpanel" [attr.aria-labelledby]="'hiring-tab-' + view()">
      @if (pipeline.failed()) {
        <div class="alert alert-error" role="alert">
          Candidates didn't load. <button class="link-btn" type="button" (click)="pipeline.retry()">Try again</button>
        </div>
      } @else if (!loaded()) {
        <p class="loading">Loading candidates…</p>
      } @else if (view() === 'board') {
        <div class="board">
          @for (column of board(); track column.title) {
            <section class="board-col" [attr.aria-label]="column.title + ': ' + column.cards.length">
              <header>
                <h2>{{ column.title }}</h2>
                <span class="count">{{ column.cards.length }}</span>
              </header>
              @for (card of column.cards; track card.candidate.id) {
                <a class="board-card" [routerLink]="['/recruitment/candidates', card.candidate.id]">
                  <span class="who">
                    <span class="b-name">{{ card.name }}</span>
                    <span class="caption">{{ card.role }}</span>
                  </span>
                  @if (card.contract) {
                    <span><span class="badge">Contract</span></span>
                  }
                  @if (card.late) {
                    <span><span class="badge badge-critical"><app-status-icon variant="danger" [size]="12" /> {{ card.note }}</span></span>
                  } @else {
                    <span>{{ card.note }}</span>
                  }
                  @if (card.age) {
                    <span class="caption">{{ card.age }}</span>
                  }
                </a>
              } @empty {
                <p class="small muted">Nobody here.</p>
              }
            </section>
          }
        </div>
      } @else {
        <div class="table-wrap">
          <table class="data-table stack">
            <caption class="visually-hidden">Candidates</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Job</th>
                <th scope="col">Stage</th>
                <th scope="col" class="num">Applied</th>
              </tr>
            </thead>
            <tbody>
              @for (candidate of listRows(); track candidate.id) {
                <tr>
                  <td>
                    <div class="person">
                      <app-avatar [name]="candidate.firstName + ' ' + candidate.lastName" />
                      <a [routerLink]="['/recruitment/candidates', candidate.id]">
                        {{ candidate.firstName }} {{ candidate.lastName }}
                      </a>
                    </div>
                  </td>
                  <td class="muted" data-label="Email">{{ candidate.email }}</td>
                  <td data-label="Job">
                    {{ candidate.jobTitle ?? candidate.position }}, {{ candidate.level.toLowerCase() }}@if (candidate.employmentType === 'Contract') {<span class="muted">, contract</span>}
                  </td>
                  <td data-label="Stage">
                    <span [class]="'badge badge-' + tone(candidate)">{{ stageLabel(candidate) }}</span>
                  </td>
                  <td class="num" data-label="Applied">{{ candidate.appliedAt | date: 'd MMM' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="empty-state">No candidates match those filters.</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
      </div>
    </div>
    `,
  styles: `
    .who { display: grid; gap: 2px; }
    .b-name { font-weight: 600; }
    .caption { font-size: var(--acme-text-xs); color: var(--acme-color-text-muted); }
    th.num { text-align: end; }
    @media (min-width: 860.02px) {
      td.num { text-align: end; }
    }
  `,
  standalone: true,
  imports: [DatePipe, RouterLink, AvatarComponent, HiringSectionsComponent, StatusIconComponent],
})
export class CandidatesListComponent {
  private readonly candidateService = inject(CandidateService);
  private readonly employeeService = inject(EmployeeService);

  readonly roles = ROLES;
  stageLabel = candidateStage;
  tone = candidateTone;

  /** Bound from `?stage=` so Home's pipeline can deep-link a column. */
  stageParam = input<string>('', { alias: 'stage' });
  stageFilter = linkedSignal(() => this.stageParam() ?? '');

  /** Bound from `?job=`, for one job's candidates. */
  jobFilter = input<string | undefined>(undefined, { alias: 'job' });
  jobName = computed(() => this.candidates().find((c) => c.jobId === Number(this.jobFilter()))?.jobTitle ?? 'that job');

  readonly types = EMPLOYMENT_TYPES;
  typeFilter = signal('');
  search = signal('');
  roleFilter = signal('');
  showRejected = signal(false);
  view = signal<'board' | 'list'>('board');
  readonly views = [{ id: 'board', label: 'Board' }, { id: 'list', label: 'List' }] as const;
  private readonly viewTabs = viewChildren<ElementRef<HTMLButtonElement>>('viewTab');

  readonly pipeline = loadable(() =>
    forkJoin({
      candidates: this.candidateService.getCandidates(),
      employees: this.employeeService.getEmployees(),
    }),
  );

  private readonly result = this.pipeline.value;

  loaded = computed(() => this.result() !== undefined);
  private readonly employees = computed(() => this.result()?.employees ?? []);
  private readonly candidates = computed(() => this.result()?.candidates ?? []);

  rejectedCount = computed(() => this.candidates().filter((c) => c.status === 'Rejected').length);

  /** Everyone still moving through the pipeline, rejected ones aside. */
  private readonly inPlay = computed(() =>
    this.candidates().filter((c) => c.status !== 'Rejected' && !c.employeeId),
  );

  private readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const role = this.roleFilter();
    const type = this.typeFilter();
    const job = Number(this.jobFilter()) || 0;
    const pool = this.showRejected()
      ? this.candidates().filter((c) => !c.employeeId)
      : this.inPlay();
    return pool.filter(
      (c) =>
        (!role || c.position === role) &&
        (!type || (c.employmentType ?? 'Permanent') === type) &&
        (!job || c.jobId === job) &&
        (!term || `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(term)),
    );
  });

  board = computed(() => buildBoard(this.filtered(), this.employees()));

  listRows = computed(() => {
    const stage = this.stageFilter();
    const rows = stage
      ? this.filtered().filter((c) => candidateStage(c) === stage)
      : this.filtered();
    return rows.slice().sort((a, b) => (b.appliedAt ?? '').localeCompare(a.appliedAt ?? ''));
  });

  summary = computed(() => {
    if (!this.loaded()) return 'Everyone being considered for a job.';
    const total = this.inPlay().length;
    if (!total) return 'No candidates in play.';
    const late = this.board()
      .flatMap((column) => column.cards)
      .filter((card) => card.late).length;
    const inPlay = `${total} ${total === 1 ? 'candidate' : 'candidates'} in play.`;
    return late
      ? `${inPlay} ${late} ${late === 1 ? 'is' : 'are'} waiting on interview scores.`
      : inPlay;
  });

  /** Arrow keys, Home and End move between the views. */
  onTabKey(event: KeyboardEvent, index: number) {
    const next = tabKeyTarget(event.key, index, this.views.length);
    if (next === null) return;
    event.preventDefault();
    this.view.set(this.views[next].id);
    this.viewTabs()[next]?.nativeElement.focus();
  }
}
