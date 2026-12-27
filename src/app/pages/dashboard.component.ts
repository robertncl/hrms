import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChildren } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { TimeOffRequestService } from '../services/time-off-request.service';
import { HomeDataService } from '../services/home-data.service';
import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';
import { Employee } from '../infrastructure/types/employee';
import { AvatarComponent } from '../shared/components/avatar.component';
import { AlertComponent } from '../shared/components/alert.component';
import { IconComponent } from '../shared/components/icon.component';
import { StatusIconComponent } from '../shared/components/status-icon.component';
import { compactWindow } from '../shared/functions/compact-window';
import { tabKeyTarget } from '../shared/functions/tab-keys';
import { candidateStage } from '../shared/functions/status-badge';
import { awayLabels } from './employees/people-table';
import { QueueItem, QueueKind, countByKind } from './home/decision-queue';
import { WeekBar, nextWeekBars, nextWeekDays, nextWeekRange } from './home/week-strip';

const POSITIONS: Employee['position'][] = ['Developer', 'Designer', 'QA', 'Manager'];
const PIPELINE_STAGES = ['CV evaluation', 'Interview preparation', 'Interview Feedback', 'Offer', 'Onboarding'];
const PIPELINE_LABELS = ['New', 'Interview', 'Feedback', 'Offer', 'Onboarding'];
const VISIBLE_QUEUE = 8;

/** "A, B and C". */
function listJoin(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * Home, built to the ACME People design: the day's context and greeting, an
 * info alert naming who is out today, then the decision queue (underline tabs
 * with counts, one action per row) beside a rail of cards for next week's
 * absences, the team and the hiring pipeline. On phones the queue is a list
 * that leads with what can't wait, and each row opens the page it's decided on.
 */
@Component({
  selector: 'app-dashboard',
  template: `
    <div class="page">
      <div class="page-header">
        <div class="intro">
          <span class="kicker">{{ today | date: 'EEEE d MMMM' }}</span>
          <h1>{{ greeting() }}</h1>
          <p>{{ summary() }}</p>
        </div>
        @if (canRequestTimeOff() || canAddPeople()) {
          <div class="page-actions">
            @if (canRequestTimeOff()) {
              <!-- One solid action per view: this is it unless "Add person" is offered. -->
              <a class="btn" [class.btn-primary]="!canAddPeople()" routerLink="/work/time-off">Request time off</a>
            }
            @if (canAddPeople()) {
              <a class="btn btn-primary" routerLink="/employees/create">Add person</a>
            }
          </div>
        }
      </div>

      @if (data(); as data) {
        @if (refused()) {
          <app-alert variant="danger" heading="Not approved"><p>{{ refused() }}</p></app-alert>
        }

        @if (approved()) {
          <app-alert variant="success" heading="Saved"><p>{{ approved() }}</p></app-alert>
        } @else if (outToday(); as out) {
          <app-alert [heading]="out.title"><p>{{ compact() ? out.names : out.body }}</p></app-alert>
        }

        <div class="layout">
          @if (compact()) {
            <section class="phone-queue" aria-labelledby="queue-title">
              <h2 id="queue-title">{{ phoneTitle() }}</h2>
              @if (phoneQueue().length) {
                <ul class="acme-list" role="list">
                  @for (item of phoneQueue(); track item.id) {
                    <li>
                      <a class="acme-list__row" [routerLink]="item.link">
                        <app-avatar [name]="item.name" size="2.25rem" />
                        <span class="acme-list__body">
                          <span class="acme-list__title">{{ item.name }}</span>
                          <span class="acme-list__meta">{{ item.what }}</span>
                        </span>
                        @if (item.tag) {
                          <span class="badge" [class.badge-warning]="item.tone === 'warning'"
                            [class.badge-critical]="item.tone === 'danger'">
                            @if (item.tone) {
                              <app-status-icon [variant]="item.tone" [size]="12" />
                            }
                            {{ item.tag }}
                          </span>
                        }
                        <app-icon class="acme-list__chevron" name="chevron-right" [size]="20" />
                      </a>
                    </li>
                  }
                </ul>
                @if (queue().length > phoneQueue().length) {
                  <button class="btn btn-block" type="button" (click)="showAll.set(true)">
                    Show {{ queue().length - phoneQueue().length }} more
                  </button>
                }
              } @else {
                <p class="empty-state">Nothing waiting on you. Enjoy it while it lasts.</p>
              }
            </section>
          } @else {
          <section class="card flush queue" aria-labelledby="queue-title">
            <div class="queue-head">
              <div class="card-header">
                <h2 id="queue-title">Needs your decision</h2>
                <span class="small muted">Most urgent first</span>
              </div>
              <div class="tabs" role="tablist" aria-label="Filter decisions">
                @for (tab of tabs(); track tab.kind; let i = $index) {
                  <button #tabButton class="tab" type="button" role="tab" [id]="'queue-tab-' + tab.kind"
                    aria-controls="queue-panel" [attr.aria-selected]="kind() === tab.kind"
                    [tabIndex]="kind() === tab.kind ? 0 : -1"
                    (click)="selectKind(tab.kind)" (keydown)="onTabKey($event, i)">{{ tab.label }} <span class="tab-count">{{ tab.count }}</span></button>
                }
              </div>
            </div>

            <div id="queue-panel" role="tabpanel" [attr.aria-labelledby]="'queue-tab-' + kind()">
              @if (visibleQueue().length) {
                <div class="rows">
                  @for (item of visibleQueue(); track item.id) {
                    <div class="row-item">
                      <app-avatar [name]="item.name" size="2.25rem" />
                      <div class="row-body">
                        <p class="small">
                          <a class="name" [routerLink]="item.link">{{ item.name }}</a>
                          <span class="what muted">{{ item.what }}</span>
                        </p>
                        <p class="small muted">{{ item.note }}</p>
                      </div>
                      @if (item.tag) {
                        <span class="badge" [class.badge-warning]="item.tone === 'warning'"
                          [class.badge-critical]="item.tone === 'danger'">
                          @if (item.tone) {
                            <app-status-icon [variant]="item.tone" [size]="12" />
                          }
                          {{ item.tag }}
                        </span>
                      }
                      <div class="row-actions">
                        @if (item.request) {
                          <button class="btn btn-sm" type="button" [disabled]="busy()"
                            (click)="approve(item)">Approve<span class="visually-hidden">: {{ item.name }}, {{ item.what }}</span></button>
                        } @else {
                          <a class="btn btn-sm" [routerLink]="item.link">{{ item.primary }}<span class="visually-hidden">: {{ item.name }}, {{ item.what }}</span></a>
                        }
                      </div>
                    </div>
                  }
                </div>
                @if (hiddenCount()) {
                  <div class="rows-footer">
                    <button class="btn btn-sm btn-ghost" type="button" (click)="showAll.set(true)">
                      Show {{ hiddenCount() }} more
                    </button>
                  </div>
                }
              } @else {
                <p class="empty-state">Nothing waiting on you. Enjoy it while it lasts.</p>
              }
            </div>
          </section>
          }

          <div class="rail">
            <section class="card" aria-labelledby="week-title">
              <div class="card-header">
                <h2 id="week-title">Who's out next week</h2>
                <span class="small muted num">{{ weekRange() }}</span>
              </div>
              @if (weekBars().length) {
                <div class="timeline week">
                  <span></span>
                  @for (day of weekDays; track day) {
                    <span class="t-head centred">{{ day }}</span>
                  }
                  @for (bar of weekBars(); track bar.id) {
                    <span class="t-name">{{ bar.name }}</span>
                    <span class="t-bar" [class.is-pending]="bar.pending"
                      [style.grid-column]="bar.column" [title]="bar.label">{{ bar.label }}</span>
                  }
                </div>
                <div class="legend">
                  <span><span class="swatch"></span>Approved</span>
                  <span><span class="swatch is-pending"></span>{{ canApprove() ? 'Waiting on you' : 'Waiting for approval' }}</span>
                </div>
              } @else {
                <p class="empty-state">Everyone is in next week.</p>
              }
            </section>

            <section class="card" aria-labelledby="team-title">
              <div class="card-header">
                <h2 id="team-title">Team</h2>
                <a class="small" routerLink="/employees">All people</a>
              </div>
              <p class="headcount">
                <strong>{{ data.employees.length }}</strong>
                <span class="small muted">{{ data.employees.length === 1 ? 'person' : 'people' }}, {{ availableCount() }} in today</span>
              </p>
              <div class="bars">
                @for (row of headcount(); track row.label) {
                  <a class="b-label" routerLink="/employees" [queryParams]="{ position: row.position }">{{ row.label }}</a>
                  <span class="meter">
                    <span [class.is-highlight]="row.highlight" [style.width.%]="row.percent"></span>
                  </span>
                  <span class="b-value num" [class.is-highlight]="row.highlight">{{ row.value }}</span>
                }
              </div>
            </section>

            @if (canHire()) {
              <section class="card" aria-labelledby="pipeline-title">
                <div class="card-header">
                  <h2 id="pipeline-title">Hiring</h2>
                  <a class="small" routerLink="/recruitment">Open board</a>
                </div>
                <ol class="pipeline">
                  @for (stage of pipeline(); track stage.label) {
                    <li>
                      <strong>{{ stage.value }}</strong>
                      <span>{{ stage.label }}</span>
                    </li>
                  }
                </ol>
              </section>
            }
          </div>
        </div>
      } @else if (failed()) {
        <div class="alert alert-error" role="alert">
          Your day didn't load. <button class="link-btn" type="button" (click)="retry()">Try again</button>
        </div>
      } @else {
        <p class="loading">Loading your day…</p>
      }
    </div>
  `,
  styles: `
    .intro { display: grid; gap: var(--acme-space-1); min-width: 0; }
    .page-header p { margin-top: 0; }

    /* Main queue beside a rail: the rail drops below on narrow screens. */
    .layout {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--acme-space-6);
    }
    .queue { flex: 999 1 560px; min-width: 0; }
    .rail {
      flex: 1 1 340px;
      min-width: 0;
      display: grid;
      gap: var(--acme-space-6);
      align-content: start;
    }

    .queue-head { padding-top: var(--acme-space-5); }
    .queue-head .card-header { margin: 0; padding: 0 var(--acme-space-5) var(--acme-space-2); }
    .queue-head .tabs { padding: 0 var(--acme-space-5); }

    /* Who and what, then the status, then the row's one action. They wrap
       rather than squeeze, so the text keeps a readable width. */
    .row-item { display: flex; flex-wrap: wrap; gap: var(--acme-space-3); }
    .row-item:first-child { border-top: 0; }
    .row-body { flex: 1 1 260px; gap: 2px; }
    .row-actions { min-width: 92px; }
    .name { color: var(--acme-color-text); font-weight: 600; text-decoration: none; }
    .what { margin-inline-start: var(--acme-space-2); }
    .name:hover { color: var(--acme-color-link); text-decoration: underline; }

    /* The phone list runs edge to edge. */
    .phone-queue { flex: 1 1 100%; min-width: 0; }
    .phone-queue .acme-list { margin-inline: calc(-1 * var(--acme-gutter)); }
    .phone-queue h2 {
      margin: 0 calc(-1 * var(--acme-gutter));
      padding: var(--acme-space-2) var(--acme-gutter);
      border-bottom: 1px solid var(--acme-color-border);
      font-size: var(--acme-text-md);
    }
    .phone-queue .btn { margin-top: var(--acme-space-4); }

    /* Mon-Fri strip: a name column plus one column per working day. */
    .timeline.week { grid-template-columns: 112px repeat(5, minmax(0, 1fr)); column-gap: 4px; }
    .legend { margin-top: var(--acme-space-4); }

    .headcount {
      display: flex;
      align-items: baseline;
      gap: var(--acme-space-3);
      margin-bottom: var(--acme-space-4);
    }
    .headcount strong {
      font: 600 var(--acme-text-4xl) / 1 var(--acme-font-sans);
      letter-spacing: var(--acme-tracking-tight);
      font-variant-numeric: tabular-nums;
    }

    .bars {
      display: grid;
      grid-template-columns: 88px minmax(0, 1fr) 20px;
      gap: var(--acme-space-2) var(--acme-space-3);
      align-items: center;
      font-size: var(--acme-text-sm);
    }
    .b-label { color: var(--acme-color-text); text-decoration: none; }
    .b-label:hover { color: var(--acme-color-link); text-decoration: underline; }
    .b-value { text-align: right; }
    .b-value.is-highlight { font-weight: 600; }

    /* One row per stage, label then count: five tiles abreast in a 360px
       rail cut "Interview" and "Onboarding" short. */
    .pipeline {
      display: grid;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--acme-text-sm);
    }
    .pipeline li {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--acme-space-3);
      padding: var(--acme-space-2) 0;
      border-top: 1px solid var(--acme-color-border);
    }
    .pipeline li:first-child { border-top: 0; padding-top: 0; }
    .pipeline li:last-child { padding-bottom: 0; }
    .pipeline span { order: -1; color: var(--acme-color-text); }
    .pipeline strong {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  `,
  imports: [DatePipe, RouterLink, AlertComponent, AvatarComponent, IconComponent, StatusIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent {
  private readonly home = inject(HomeDataService);
  private readonly timeOffRequestService = inject(TimeOffRequestService);
  private readonly user = inject(AuthService).currentUser;
  private readonly permissions = inject(PermissionsService);
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabButton');

  canApprove = this.permissions.can('ApproveTimeOff');
  canHire = this.permissions.can('ManageHiring');
  private readonly canAssign = this.permissions.can('AssignTraining');
  private readonly canDecidePay = this.permissions.can('ManageCompensation');
  canAddPeople = this.permissions.can('CreateEmployee');
  /** Approvers book for anyone; everyone else only for themselves. */
  canRequestTimeOff = computed(() => this.canApprove() || this.user()?.employeeId !== undefined);

  private readonly viewer = this.home.viewer;

  readonly today = new Date();
  readonly weekDays = nextWeekDays();

  busy = signal(false);
  kind = signal<QueueKind>('all');
  showAll = signal(false);
  readonly compact = compactWindow();
  /** "Approved Harper Nguyen's vacation." after an approval from the queue. */
  approved = signal('');
  /** Why an approval was turned down by the API (over balance, for instance). */
  refused = signal('');

  /** Shared with the app bar's count, so the two never disagree and load only once. */
  data = this.home.data;
  failed = this.home.failed;

  constructor() {
    this.home.load();
  }

  retry() {
    this.home.refresh();
  }

  greeting = computed(() => {
    const hour = this.today.getHours();
    const partOfDay = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const firstName = this.user()?.name.split(' ')[0];
    return firstName ? `${partOfDay}, ${firstName}` : partOfDay;
  });

  private readonly employees = computed(() => this.data()?.employees ?? []);
  private readonly requests = computed(() => this.data()?.requests ?? []);
  private readonly candidates = computed(() => this.data()?.candidates ?? []);

  availableCount = computed(() => this.employees().filter((e) => e.isAvailable).length);

  /** Who is away today, until when, and why if this viewer may know, for the info alert above the queue. */
  outToday = computed(() => {
    const away = this.employees().filter((e) => !e.isAvailable);
    if (!away.length) return null;
    const reasons = awayLabels(this.requests(), this.today);
    const people = away.map((e) => {
      const name = `${e.firstName} ${e.lastName}`;
      // "Sick Leave until 18 Oct" reads as "sick leave until 18 Oct" mid-sentence.
      const [what, until] = (reasons[e.id] ?? '').split(' until ');
      if (!what) return name;
      if (what === 'Away') return until ? `${name} (until ${until})` : name;
      return `${name} (${what.toLowerCase()}${until ? ` until ${until}` : ''})`;
    });
    return {
      names: `${listJoin(away.map((e) => `${e.firstName} ${e.lastName}`))}.`,
      title: `${away.length} ${away.length === 1 ? 'person is' : 'people are'} out today`,
      body: `${listJoin(people)}.`,
    };
  });

  /** Everything waiting on this user, time off and hiring together. */
  queue = this.home.queue;

  private readonly counts = computed(() => countByKind(this.queue()));

  tabs = computed(() => {
    const counts = this.counts();
    // A tab for each kind of decision this role can make.
    return [
      { kind: 'all' as QueueKind, label: 'All', count: counts.all, shown: true },
      { kind: 'timeoff' as QueueKind, label: 'Time off', count: counts.timeoff, shown: this.canApprove() },
      { kind: 'hiring' as QueueKind, label: 'Hiring', count: counts.hiring, shown: this.canHire() },
      // Training items are either everyone's (assigners) or your own (if you have a People record).
      { kind: 'training' as QueueKind, label: 'Training', count: counts.training, shown: this.canAssign() || this.viewer().employeeId !== undefined },
      { kind: 'pay' as QueueKind, label: 'Pay', count: counts.pay, shown: this.canDecidePay() },
      { kind: 'reviews' as QueueKind, label: 'Reviews', count: counts.reviews, shown: counts.reviews > 0 },
      { kind: 'tasks' as QueueKind, label: 'Tasks', count: counts.tasks, shown: counts.tasks > 0 },
    ].filter((tab) => tab.shown);
  });

  filteredQueue = computed(() => {
    const kind = this.kind();
    return kind === 'all' ? this.queue() : this.queue().filter((item) => item.kind === kind);
  });

  visibleQueue = computed(() =>
    this.showAll() ? this.filteredQueue() : this.filteredQueue().slice(0, VISIBLE_QUEUE),
  );

  /** Phones have no tabs: what can't wait comes first, and the rest on request. */
  private readonly urgent = computed(() => this.queue().filter((item) => item.urgent));
  phoneQueue = computed(() => {
    if (this.showAll()) return this.queue();
    return this.urgent().length ? this.urgent() : this.queue().slice(0, VISIBLE_QUEUE);
  });
  phoneTitle = computed(() => (this.urgent().length && !this.showAll() ? "Can't wait" : 'Needs your decision'));

  hiddenCount = computed(() => this.filteredQueue().length - this.visibleQueue().length);

  summary = computed(() => {
    const total = this.counts().all;
    if (!total) return 'Nothing needs your decision today.';
    const urgent = this.urgent().length;
    const things = `${total} ${total === 1 ? 'thing needs' : 'things need'} your decision.`;
    return urgent ? `${things} ${urgent} can't wait.` : things;
  });

  weekRange = computed(() => nextWeekRange(this.today));

  weekBars = computed<WeekBar[]>(() =>
    nextWeekBars(this.requests(), this.employees(), this.today),
  );

  headcount = computed(() => {
    const employees = this.employees();
    const counts = POSITIONS.map((position) => ({
      position,
      label: position === 'QA' ? 'QA' : `${position}s`,
      value: employees.filter((e) => e.position === position).length,
    }));
    const max = Math.max(1, ...counts.map((c) => c.value));
    // Blue marks one takeaway only: the largest group, and it is labelled.
    return counts.map((c) => ({
      ...c,
      percent: (c.value / max) * 100,
      highlight: c.value === max,
    }));
  });

  pipeline = computed(() => {
    const candidates = this.candidates();
    return PIPELINE_STAGES.map((stage, i) => ({
      label: PIPELINE_LABELS[i],
      value: candidates.filter((c) => candidateStage(c) === stage).length,
    }));
  });

  selectKind(kind: QueueKind) {
    this.kind.set(kind);
    this.showAll.set(false);
  }

  /** Arrow keys, Home and End move between tabs, as the ACME Tabs do. */
  onTabKey(event: KeyboardEvent, index: number) {
    const tabs = this.tabs();
    const next = tabKeyTarget(event.key, index, tabs.length);
    if (next === null) return;
    event.preventDefault();
    this.selectKind(tabs[next].kind);
    this.tabButtons()[next]?.nativeElement.focus();
  }

  approve(item: QueueItem) {
    const request = item.request;
    if (!request) return;
    this.busy.set(true);
    this.refused.set('');
    this.timeOffRequestService.approveRequest(request.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.approved.set(`Approved ${item.name}'s ${(request.type ?? 'time off').toLowerCase()}.`);
        this.home.refresh();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.approved.set('');
        this.refused.set(error.error?.message ?? `${item.name}'s request couldn't be approved. Try again.`);
      },
    });
  }
}
