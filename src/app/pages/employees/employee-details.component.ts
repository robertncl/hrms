import { NgOptimizedImage } from '@angular/common';
import { Component, DestroyRef, Input, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription, forkJoin } from 'rxjs';
import { Employee } from 'src/app/infrastructure/types/employee';
import { Project } from 'src/app/infrastructure/types/project';
import { TimeOffRequest } from 'src/app/infrastructure/types/time-off-request.type';
import { EmployeeService } from 'src/app/services/employee.service';
import { ContractCardComponent } from './components/contract-card.component';
import { ProjectService } from 'src/app/services/project.service';
import { TimeOffRequestService } from 'src/app/services/time-off-request.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { CourseService } from 'src/app/services/course.service';
import { EnrollmentService } from 'src/app/services/enrollment.service';
import { Enrollment } from 'src/app/infrastructure/types/course';
import { enrollmentLabel, enrollmentTone, isOverdue } from '../learning/learning';
import { absenceType, clashInfo, formatDay, formatRange } from 'src/app/shared/functions/absence';
import { awayLabels } from './people-table';
import { AuthService } from 'src/app/services/auth.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { LeaveBalanceService } from 'src/app/services/leave-balance.service';
import { LeaveBalance, workingDays } from 'src/app/shared/functions/leave';
import { PermissionsService } from 'src/app/services/permissions.service';
import { formatLongDate, tenure } from 'src/app/shared/functions/tenure';
import { CompensationService } from 'src/app/services/compensation.service';
import { JourneyService } from 'src/app/services/journey.service';
import { DocumentService } from 'src/app/services/document.service';
import { DocumentRecord } from 'src/app/infrastructure/types/document';
import { daysToExpiry } from 'src/app/shared/functions/documents';
import { Journey } from 'src/app/infrastructure/types/journey';
import { isOverdue as isTaskOverdue, journeyDateLabel, journeyProgress } from 'src/app/shared/functions/journeys';
import { EQUITY_CURRENCY } from 'src/app/infrastructure/types/compensation';
import { formatMoney } from 'src/app/shared/functions/pay';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { PaySummary, STANDING_LABEL, paySummary } from '../compensation/compensation';

@Component({
  selector: 'app-employee-details',
  template: `
    <div class="page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a routerLink="/employees">People</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{{ fullName }}</span>
      </nav>

      <div class="profile-head">
        <app-avatar [name]="fullName" [src]="employee.profilePicture"
          [away]="!employee.isAvailable" size="4.5rem" />
        <div class="who">
          <h1>{{ fullName }}</h1>
          <div class="meta">
            <span>{{ employee.jobTitle || employee.level + ' ' + employee.position.toLowerCase() }}</span>
            <span aria-hidden="true">·</span>
            @if (employee.department) {
              <a routerLink="/employees" [queryParams]="{ department: employee.department }">{{ employee.department }}</a>
              <span aria-hidden="true">·</span>
            }
            <a [href]="'mailto:' + employee.email">{{ employee.email }}</a>
            <span aria-hidden="true">·</span>
            <span class="status" [class.is-away]="!employee.isAvailable">{{ statusLabel() }}</span>
          </div>
        </div>
        @if (canEditThis()) {
          <div class="page-actions">
            <a class="btn btn-primary" [routerLink]="['/employees/edit', employee.id]">Edit details</a>
          </div>
        }
      </div>

      <div class="split even">
        <div class="stack">
          @if (canApproveThis() && pending(); as request) {
            <section class="callout" aria-labelledby="pending-title">
              <div class="callout-body">
                <strong id="pending-title">
                  {{ employee.firstName }} asked for {{ formatRange(request.startDate, request.endDate) }} off
                </strong>
                <span>
                  {{ request.type }}, {{ days(request) }}.
                  {{ impact() }}{{ request.comment ? ' “' + request.comment + '”' : '' }}
                </span>
              </div>
              <button class="btn btn-sm btn-ghost" type="button" [disabled]="busy()"
                (click)="resolve(request, 'Rejected')">Decline</button>
              <button class="btn btn-sm btn-primary" type="button" [disabled]="busy()"
                (click)="resolve(request, 'Approved')">Approve</button>
            </section>
          }

          <section class="card" aria-labelledby="projects-title">
            <h2 id="projects-title">Projects</h2>
            @if (loaded()) {
              @if (projects().length) {
                <div class="rows project-rows">
                  @for (project of projects(); track project.id) {
                    <div class="project-row">
                      @if (project.image) {
                        <div class="thumb">
                          <img [ngSrc]="project.image" [loaderParams]="{ src: project.image }" fill
                            disableOptimizedSrcset alt="" />
                        </div>
                      }
                      <div class="p-body">
                        <a [routerLink]="['/work/projects', project.id]">{{ project.name }}</a>
                        <span class="muted small">{{ project.description }}</span>
                      </div>
                      <span class="muted small num">
                        {{ project.employees.length }} {{ project.employees.length === 1 ? 'person' : 'people' }}
                      </span>
                    </div>
                  }
                </div>
              } @else {
                <p class="muted small">Not on a project yet.</p>
              }
            } @else {
              <p class="loading">Loading projects…</p>
            }
          </section>

          @if (canSeeTraining()) {
          <section class="card" aria-labelledby="learning-title">
            <div class="card-header">
              <h2 id="learning-title">Learning</h2>
              @if (training().length) {
                <span class="small muted">{{ completedTraining() }} of {{ training().length }} complete</span>
              }
            </div>
            @if (loaded()) {
              @if (training().length) {
                <div class="rows learning-rows">
                  @for (item of training(); track item.enrollment.id) {
                    <div class="learning-row">
                      <div class="l-body">
                        <a [routerLink]="['/learning/courses', item.enrollment.courseId]">{{ item.title }}</a>
                        <span class="muted small">{{ dueLabel(item.enrollment) }}</span>
                      </div>
                      <app-progress-meter [value]="item.enrollment.progress"
                        [label]="item.title + ' progress'" />
                      <span [class]="'badge badge-' + tone(item.enrollment)">
                        {{ courseStatus(item.enrollment) }}
                      </span>
                    </div>
                  }
                </div>
              } @else {
                <p class="muted small">No training assigned.</p>
              }
            } @else {
              <p class="loading">Loading training…</p>
            }
          </section>
          }
        </div>

        <div class="stack">
          <section class="card" aria-labelledby="details-title">
            <div class="card-header">
              <h2 id="details-title">Details</h2>
              <span class="header-links">
                <a class="small" routerLink="/employees/org" [queryParams]="{ focus: employee.id }">See in org chart</a>
                @if (canAudit()) {
                  <a class="small" routerLink="/audit" [queryParams]="{ employeeId: employee.id }">History</a>
                }
              </span>
            </div>
            <dl class="details-list">
              <dt>Job title</dt><dd>{{ employee.jobTitle || '—' }}</dd>
              <dt>Department</dt><dd>{{ employee.department || '—' }}</dd>
              <dt>Role</dt><dd>{{ employee.position }}</dd>
              <dt>Level</dt><dd>{{ employee.level }}</dd>
              <dt>Email</dt><dd>{{ employee.email }}</dd>
              <dt>Location</dt><dd>{{ employee.location || '—' }}</dd>
              <dt>Employment</dt>
              <dd>
                {{ employee.employmentType ?? 'Permanent' }}
                @if (employee.contractEndsAt) { <span class="muted">· until {{ longDate(employee.contractEndsAt) }}</span> }
              </dd>
              <dt>Started</dt>
              <dd>
                @if (employee.startDate) {
                  {{ longDate(employee.startDate) }} <span class="muted">· {{ tenure(employee.startDate) }}</span>
                } @else {
                  —
                }
              </dd>
              <dt>Reports to</dt>
              <dd>
                @if (manager(); as manager) {
                  <a [routerLink]="['/employees/details', manager.id]">{{ manager.firstName }} {{ manager.lastName }}</a>
                } @else {
                  —
                }
              </dd>
              @if (reports().length) {
                <dt>Direct reports</dt>
                <dd class="reports">
                  @for (report of reports(); track report.id; let last = $last) {
                    <a [routerLink]="['/employees/details', report.id]">{{ report.firstName }} {{ report.lastName }}</a>{{ last ? '' : ', ' }}
                  }
                </dd>
              }
              <dt>Status</dt><dd>{{ statusLabel() }}</dd>
              <dt>Employee ID</dt><dd class="num">#{{ employee.id }}</dd>
            </dl>
          </section>

          @if (canSeePrivate()) {
            <section class="card" aria-labelledby="private-title" aria-describedby="private-note">
              <h2 id="private-title">Private details</h2>
              <p id="private-note" class="small muted private-note">
                {{ isSelf() ? 'Only you and HR see these.' : 'Only HR and ' + employee.firstName + ' see these.' }}
              </p>
              <dl class="details-list">
                <dt>Phone</dt>
                <dd>
                  @if (employee.phone) {
                    <a [href]="'tel:' + employee.phone.replaceAll(' ', '')">{{ employee.phone }}</a>
                  } @else {
                    —
                  }
                </dd>
                <dt>Personal email</dt>
                <dd>
                  @if (employee.personalEmail) {
                    <a [href]="'mailto:' + employee.personalEmail">{{ employee.personalEmail }}</a>
                  } @else {
                    —
                  }
                </dd>
              </dl>
            </section>
          }

          @if (documents(); as docs) {
            <section class="card" aria-labelledby="documents-title">
              <div class="card-header">
                <h2 id="documents-title">Documents</h2>
                <a class="small" routerLink="/documents" [queryParams]="canManageDocs() ? { employeeId: employee.id } : {}">All documents</a>
              </div>
              @if (docs.length) {
                <ul class="plain-list" role="list">
                  @for (doc of docs.slice(0, 4); track doc.id) {
                    <li>
                      <span>{{ doc.title }}</span>
                      <span class="muted small">{{ doc.category }}{{ expiryNote(doc) }}</span>
                    </li>
                  }
                </ul>
              } @else {
                <p class="muted small">No documents on file.</p>
              }
              <p class="small muted private-note">{{ isSelf() ? 'Only you and HR see these.' : 'Only ' + employee.firstName + ' and HR see these.' }}</p>
            </section>
          }

          @if (journey(); as journey) {
            <section class="card" aria-labelledby="journey-title">
              <div class="card-header">
                <h2 id="journey-title">{{ journey.journey.kind }}</h2>
                <a class="small" [routerLink]="['/journeys', journey.journey.id]">Checklist</a>
              </div>
              <app-progress-meter [value]="journey.progress.percent" [label]="journey.journey.kind + ' progress'" />
              <p class="small muted journey-note">
                {{ journey.label }} · {{ journey.progress.done }} of {{ journey.progress.total }} tasks done
                @if (journey.overdue) { · <span class="late">{{ journey.overdue }} overdue</span> }
              </p>
            </section>
          }

          @if (employee.employmentType === 'Contract') {
            @if (employee.contractEndsAt) {
              <app-contract-card [employeeId]="employee.id" />
            }
          } @else if (pay(); as pay) {
            <section class="card" aria-labelledby="pay-title">
              <div class="card-header">
                <h2 id="pay-title">Pay and equity</h2>
                <a class="small" [routerLink]="['/compensation', employee.id]">See all</a>
              </div>
              <dl class="details-list">
                <dt>Base salary</dt>
                <dd>
                  @if (pay.salary; as salary) {
                    {{ money(salary.baseSalary, salary.currency) }} a year
                    @if (pay.standing; as standing) {
                      <span class="badge" [class.badge-warning]="standing !== 'within'">{{ standingLabel[standing] }}</span>
                    }
                  } @else {
                    —
                  }
                </dd>
                <dt>Equity vested</dt>
                <dd>
                  @if (pay.sharesVested) {
                    {{ money(pay.vestedValue, equityCurrency) }} · {{ pay.sharesVested.toLocaleString('en-GB') }} shares
                  } @else if (pay.sharesGranted) {
                    Not vested yet
                  } @else {
                    None
                  }
                </dd>
                @if (pay.pending.length) {
                  <dt>Proposed</dt>
                  <dd>{{ money(pay.pending[0].baseSalary, pay.pending[0].currency) }}, waiting for HR</dd>
                }
              </dl>
              <p class="small muted private-note">
                {{ isSelf() ? 'Only you, your leads and HR see this.' : 'Only ' + employee.firstName + ', their leads and HR see this.' }}
              </p>
            </section>
          }

          <section class="card" aria-labelledby="timeoff-title">
            <div class="card-header">
              <h2 id="timeoff-title">Time off</h2>
              <a class="small" routerLink="/work/time-off">All requests</a>
            </div>
            @if (balances().length) {
              <dl class="balances" aria-label="Leave left this year">
                @for (balance of balances(); track balance.type) {
                  <div>
                    <dt>{{ leaveLabel(balance.type) }}</dt>
                    <dd>
                      <strong>{{ balance.remaining }}</strong> of {{ balance.entitlement }} {{ balance.entitlement === 1 ? 'day' : 'days' }} left
                      @if (balance.pending) {
                        <span class="muted">· {{ balance.pending }} waiting</span>
                      }
                    </dd>
                  </div>
                }
              </dl>
            }
            @if (history().length) {
              <div class="rows time-rows">
                @for (request of history(); track request.id) {
                  <div class="time-row">
                    <div class="t-body">
                      <strong>{{ formatRange(request.startDate, request.endDate) }}</strong>
                      <span class="muted small">{{ request.type }} · {{ days(request) }}</span>
                    </div>
                    <span class="badge" [class.badge-selected]="request.status === 'Pending'"
                      [class.badge-critical]="request.status === 'Rejected'">
                      {{ request.status === 'Pending' ? (canApproveThis() ? 'Waiting on you' : 'Waiting for approval') : request.status }}
                    </span>
                  </div>
                }
              </div>
            } @else {
              <p class="muted small">No time off booked.</p>
            }
          </section>
        </div>
      </div>

    </div>
    `,
  styles: `
    .journey-note { margin: var(--acme-space-2) 0 0; }
    .header-links { display: flex; gap: var(--acme-space-3); }
    .late { color: var(--acme-color-danger); }
    .profile-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--acme-space-5);
    }
    .profile-head .who { flex: 1 1 18rem; }
    .profile-head h1 { margin: 0; }

    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--acme-space-3);
      margin-top: var(--acme-space-2);
      font-size: var(--acme-text-sm);
      color: var(--acme-color-text-muted);
    }
    .meta a { text-decoration: none; }
    .meta a:hover { text-decoration: underline; }

    .project-row,
    .time-row {
      display: grid;
      align-items: center;
      gap: var(--acme-space-3);
      padding: var(--acme-space-3) 0;
      border-top: 1px solid var(--app-hairline);
    }
    .project-row { grid-template-columns: 56px minmax(0, 1fr) auto; }
    .time-row { grid-template-columns: minmax(0, 1fr) auto; }

    .thumb {
      position: relative;
      width: 56px;
      height: 40px;
      border-radius: var(--acme-radius-sm);
      overflow: hidden;
      background: var(--acme-color-surface);
    }
    .thumb img { object-fit: cover; }

    .p-body, .t-body { display: grid; min-width: 0; }
    .p-body a { font-weight: 600; text-decoration: none; }
    .p-body .muted {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .t-body strong { font-size: var(--acme-text-sm); }

    .learning-row {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(7rem, 1fr) 6.5rem;
      align-items: center;
      gap: var(--acme-space-2) var(--acme-space-5);
      padding: var(--acme-space-3) 0;
      border-top: 1px solid var(--app-hairline);
    }
    .l-body { display: grid; min-width: 0; }
    .l-body a { font-weight: 600; text-decoration: none; }
    .learning-row .badge { justify-self: start; }
    .reports a { white-space: nowrap; }
    .balances {
      display: grid;
      gap: var(--acme-space-1);
      margin: 0 0 var(--acme-space-3);
      font-size: var(--acme-text-sm);
    }
    .balances div { display: flex; justify-content: space-between; gap: var(--acme-space-3); }
    .balances dt { color: var(--acme-color-text-muted); }
    .balances dd { margin: 0; text-align: right; }
    .private-note { margin: calc(-1 * var(--acme-space-2)) 0 var(--acme-space-4); }

    @media (max-width: 560px) {
      .learning-row { grid-template-columns: minmax(0, 1fr); }
    }
  `,
  standalone: true,
  imports: [NgOptimizedImage, RouterLink, AvatarComponent, ProgressMeterComponent, ContractCardComponent],
})
export class EmployeeDetailsComponent implements OnInit {
  private readonly person = signal<Employee | undefined>(undefined);
  private initialized = false;
  private loading?: Subscription;
  private documentsLoading?: Subscription;
  private balancesLoading?: Subscription;

  /**
   * Route data. Moving from one profile to another (say, from "Reports to")
   * reuses this component, so every new person triggers a fresh load.
   */
  @Input() set employee(value: Employee) {
    const previous = this.person();
    this.person.set(value);
    if (this.initialized && value.id !== previous?.id) {
      this.loaded.set(false);
      this.load();
    }
  }
  get employee(): Employee {
    return this.person()!;
  }

  private readonly projectService = inject(ProjectService);
  private readonly employeeService = inject(EmployeeService);
  private readonly timeOffRequestService = inject(TimeOffRequestService);
  private readonly courseService = inject(CourseService);
  private readonly enrollmentService = inject(EnrollmentService);

  private readonly permissions = inject(PermissionsService);
  private readonly user = inject(AuthService).currentUser;

  formatRange = formatRange;
  tone = enrollmentTone;
  courseStatus = enrollmentLabel;
  longDate = formatLongDate;
  tenure = (startDate: string) => tenure(startDate);

  private readonly canEdit = this.permissions.can('EditEmployeeGeneralDetails');
  private readonly canApprove = this.permissions.can('ApproveTimeOff');
  private readonly canAssign = this.permissions.can('AssignTraining');
  private readonly access = inject(AccessScope);
  private readonly leaveBalanceService = inject(LeaveBalanceService);
  private readonly compensationService = inject(CompensationService);
  private readonly canViewPay = this.permissions.can('ViewCompensation');
  readonly canAudit = this.permissions.can('ViewAuditLog');
  private payLoading?: Subscription;
  private readonly journeyService = inject(JourneyService);
  private readonly documentService = inject(DocumentService);
  readonly canManageDocs = this.permissions.can('ManageDocuments');
  /** Their own documents, for them and HR; null hides the card. */
  documents = signal<DocumentRecord[] | null>(null);
  private journeyLoading?: Subscription;
  /** Their onboarding or offboarding under way, for the people who can see it. */
  journey = signal<{ journey: Journey; label: string; progress: ReturnType<typeof journeyProgress>; overdue: number } | null>(null);
  /** This person's pay today, when the viewer may see it. */
  pay = signal<PaySummary | null>(null);
  readonly standingLabel = STANDING_LABEL;
  readonly equityCurrency = EQUITY_CURRENCY;
  readonly money = formatMoney;
  /** Editing and approving reach only the people in the viewer's scope. */
  private readonly inScope = computed(() => this.access.covers(this.colleagues(), this.employee.id));
  canEditThis = computed(() => this.canEdit() && this.inScope());
  canApproveThis = computed(() => this.canApprove() && this.inScope());
  /** What this person has left to book; shown to them, their approver and HR. */
  balances = signal<LeaveBalance[]>([]);
  leaveLabel = (type: LeaveBalance['type']) => (type === 'Other' ? 'Personal' : absenceType(type));
  private readonly canSeeAllPrivate = this.permissions.can('EditEmployeePrivateDetails');
  /** Private details are for HR and for the person themselves. */
  isSelf = computed(() => this.user()?.employeeId === this.employee?.id);
  /** Training is for the person and whoever assigns it to them, as the API has it. */
  canSeeTraining = computed(() => this.isSelf() || (this.canAssign() && this.inScope()));
  canSeePrivate = computed(() => this.canSeeAllPrivate() || this.isSelf());

  projects = signal<Project[]>([]);
  loaded = signal(false);
  busy = signal(false);

  private readonly requests = signal<TimeOffRequest[]>([]);
  private readonly colleagues = signal<Employee[]>([]);
  /** This person's courses, overdue first, then unfinished, then completed. */
  training = signal<{ enrollment: Enrollment; title: string }[]>([]);
  completedTraining = computed(
    () => this.training().filter((item) => item.enrollment.status === 'Completed').length,
  );
  private readonly away = signal<Record<number, string>>({});

  get fullName(): string {
    return `${this.employee.firstName} ${this.employee.lastName}`;
  }

  /** This person's requests, newest first. */
  history = computed(() =>
    this.requests()
      .filter((request) => request.employeeId === this.employee.id)
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
  );

  pending = computed(() => this.history().find((request) => request.status === 'Pending'));

  manager = computed(() => this.colleagues().find((person) => person.id === this.employee.managerId));
  /** Who reports to this person, by name. */
  reports = computed(() =>
    this.colleagues()
      .filter((person) => person.managerId === this.employee.id)
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`)),
  );

  /** Cover impact for the pending request, so it is decidable right here. */
  impact = computed(() => {
    const request = this.pending();
    return request ? clashInfo(request, this.requests(), this.colleagues()).text : '';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancelLoads());
  }

  ngOnInit() {
    this.initialized = true;
    this.load();
  }

  /**
   * Drops every request still under way. Each is for the person shown when
   * it was sent: one answering after the page has moved on would put the
   * previous person's documents, pay or balances on this one's profile.
   */
  private cancelLoads() {
    for (const loading of [this.loading, this.documentsLoading, this.balancesLoading, this.payLoading, this.journeyLoading]) {
      loading?.unsubscribe();
    }
  }

  private load() {
    this.cancelLoads();
    // Nothing of the previous person's stays on screen while this one loads.
    this.documents.set(null);
    this.journey.set(null);
    this.pay.set(null);
    this.balances.set([]);
    this.loading = forkJoin({
      projects: this.projectService.getProjectsByEmployeeId(this.employee.id),
      employees: this.employeeService.getEmployees(),
      requests: this.timeOffRequestService.getRequests(),
      enrollments: this.enrollmentService.getEnrollmentsByEmployee(this.employee.id),
      courses: this.courseService.getCourses(),
    }).subscribe(({ projects, employees, requests, enrollments, courses }) => {
      this.projects.set(projects);
      this.colleagues.set(employees);
      this.requests.set(requests);
      this.away.set(awayLabels(requests));

      const titles = new Map(courses.map((course) => [course.id, course.title]));
      // Overdue first: that is the row somebody has to act on.
      const rank = (enrollment: Enrollment) =>
        isOverdue(enrollment) ? 0 : enrollment.status === 'Completed' ? 2 : 1;
      this.training.set(
        enrollments
          .map((enrollment) => ({
            enrollment,
            title: titles.get(enrollment.courseId) ?? `Course #${enrollment.courseId}`,
          }))
          .sort((a, b) => rank(a.enrollment) - rank(b.enrollment)),
      );

      this.loaded.set(true);
      this.loadBalances();
      this.loadPay();
      this.loadJourney();
      this.loadDocuments();
    });
  }

  /** Pay is shown to the person, the leads above them, and HR. The API filters it the same way. */
  private loadDocuments() {
    if (!this.isSelf() && !this.canManageDocs()) {
      this.documents.set(null);
      return;
    }
    this.documentsLoading?.unsubscribe();
    this.documentsLoading = this.documentService.getDocuments(this.employee.id).subscribe({
      next: (docs) => this.documents.set([...docs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))),
      error: () => this.documents.set(null),
    });
  }

  expiryNote(doc: DocumentRecord): string {
    const days = daysToExpiry(doc, toIsoDate(new Date()));
    if (days === null) return '';
    return days < 0 ? ' · expired' : days <= 30 ? ` · expires in ${days} ${days === 1 ? 'day' : 'days'}` : '';
  }

  /** The API only returns journeys the viewer may see, so an empty answer just means no card. */
  private loadJourney() {
    const today = toIsoDate(new Date());
    this.journeyLoading?.unsubscribe();
    this.journeyLoading = forkJoin({
      journeys: this.journeyService.getJourneys(this.employee.id),
      tasks: this.journeyService.getTasks({ employeeId: this.employee.id }),
    }).subscribe({
      next: ({ journeys, tasks }) => {
        const journey = journeys.find((j) => j.status === 'Active');
        const own = tasks.filter((t) => t.journeyId === journey?.id);
        this.journey.set(journey
          ? { journey, label: journeyDateLabel(journey, today), progress: journeyProgress(own), overdue: own.filter((t) => isTaskOverdue(t, today)).length }
          : null);
      },
      error: () => this.journey.set(null),
    });
  }

  private loadPay() {
    if (!this.isSelf() && !(this.canViewPay() && this.inScope())) {
      this.pay.set(null);
      return;
    }
    const today = toIsoDate(new Date());
    this.payLoading?.unsubscribe();
    this.payLoading = forkJoin({
      changes: this.compensationService.getSalaryChanges(this.employee.id),
      bands: this.compensationService.getPayBands(),
      grants: this.compensationService.getGrants(this.employee.id),
      prices: this.compensationService.getSharePrices(),
    }).subscribe({
      next: ({ changes, bands, grants, prices }) => this.pay.set(paySummary(this.employee, changes, bands, grants, prices, today)),
      error: () => this.pay.set(null),
    });
  }

  private loadBalances() {
    // The API refuses balances outside your own and your team's, so don't ask.
    if (!this.isSelf() && !this.canApproveThis()) {
      this.balances.set([]);
      return;
    }
    this.balancesLoading?.unsubscribe();
    this.balancesLoading = this.leaveBalanceService.getBalances(this.employee.id).subscribe({
      next: (balances) => this.balances.set(balances),
      error: () => this.balances.set([]),
    });
  }

  statusLabel(): string {
    return this.employee.isAvailable ? 'In today' : (this.away()[this.employee.id] ?? 'Away');
  }

  /** "Completed 3 Oct", "Due 20 Oct", or "No due date". */
  dueLabel(enrollment: Enrollment): string {
    if (enrollment.status === 'Completed') {
      return enrollment.completedAt ? `Completed ${formatDay(enrollment.completedAt)}` : 'Completed';
    }
    return enrollment.dueDate ? `Due ${formatDay(enrollment.dueDate)}` : 'No due date';
  }

  days(request: TimeOffRequest): string {
    // Leave is counted in working days: weekends and public holidays are free.
    const count = workingDays(request.startDate, request.endDate, this.employee.location);
    return `${count} ${count === 1 ? 'day' : 'days'}`;
  }

  resolve(request: TimeOffRequest, status: 'Approved' | 'Rejected') {
    this.busy.set(true);
    const action = status === 'Approved'
      ? this.timeOffRequestService.approveRequest(request.id)
      : this.timeOffRequestService.rejectRequest(request.id);
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.load();
      },
      error: () => this.busy.set(false),
    });
  }
}
