import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { Course, Enrollment } from 'src/app/infrastructure/types/course';
import { CourseService } from 'src/app/services/course.service';
import { EnrollmentService } from 'src/app/services/enrollment.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { inScope } from 'src/app/shared/functions/org';
import { AuthService } from 'src/app/services/auth.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { BarListComponent, BarListItem } from 'src/app/shared/components/bar-list.component';
import { StatusIconComponent } from 'src/app/shared/components/status-icon.component';
import { formatDay } from 'src/app/shared/functions/absence';
import { daysFromToday } from 'src/app/shared/functions/dates';
import { COURSE_CATEGORIES, formatDuration, isOverdue, trainingTotals } from './learning';

@Component({
  selector: 'app-learning-overview',
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Learning</h1>
          <p>Courses, assignments and compliance training.</p>
        </div>
        @if (canManage()) {
          <div class="page-actions">
            <a class="btn btn-primary" routerLink="/learning/courses/new">Create course</a>
          </div>
        }
      </div>

      @if (data.hasValue()) {
        <section class="card flush" aria-label="Learning figures">
          <dl class="stats">
            <div class="stat">
              <dt>Overdue</dt>
              <dd class="stat-value">{{ overdueList().length }}</dd>
              <dd class="stat-note">{{ !canAssign() ? 'Of your own courses' : orgWide() ? 'Past their due date' : 'In your team' }}</dd>
            </div>
            <div class="stat">
              <dt>Active assignments</dt>
              <dd class="stat-value">{{ activeCount() }}</dd>
              <dd class="stat-note">Not yet completed</dd>
            </div>
            <div class="stat">
              <dt>Mandatory training</dt>
              <dd class="stat-value">{{ mandatoryRate() }}%</dd>
              <dd class="stat-note">Complete across the company</dd>
            </div>
            <div class="stat">
              <dt>All training</dt>
              <dd class="stat-value">{{ overall().rate }}%</dd>
              <dd class="stat-note">{{ overall().completed }} of {{ overall().enrolled }} assignments complete</dd>
            </div>
          </dl>
        </section>

        <div class="panels">
          <section class="card">
            <div class="card-header">
              <h2>{{ !canAssign() ? 'Your overdue training' : orgWide() ? 'Overdue training' : "Your team's overdue training" }}</h2>
            </div>
            @if (overdueList().length) {
              <ul class="list">
                @for (enrollment of overdueList().slice(0, 6); track enrollment.id) {
                  <li>
                    <app-avatar [name]="employeeName(enrollment.employeeId)" size="2rem" />
                    <div class="grow">
                      <a [routerLink]="['/employees/details', enrollment.employeeId]">{{ employeeName(enrollment.employeeId) }}</a>
                      <span class="muted"><a [routerLink]="['/learning/courses', enrollment.courseId]">{{ courseTitle(enrollment.courseId) }}</a>, {{ enrollment.progress ? enrollment.progress + '% done' : 'not started' }}</span>
                    </div>
                    <span class="badge badge-critical"><app-status-icon variant="danger" [size]="12" /> Due {{ enrollment.dueDate | date: 'd MMM' }}</span>
                  </li>
                }
              </ul>
            } @else {
              <p class="empty-state">{{ canAssign() ? 'Nothing overdue. Everyone is on track.' : 'Nothing overdue. You are on track.' }}</p>
            }
          </section>

          <section class="card">
            <div class="card-header">
              <h2>Completion by course</h2>
            </div>
            <app-bar-list [items]="completionByCourse()" unit="%" [scaleMax]="100" label="Completion by course" />
            @if (behind(); as behind) {
              <p class="small muted takeaway">{{ behind }}</p>
            }
          </section>
        </div>

        <section class="catalog" aria-labelledby="catalog-title">
          <div class="catalog-header">
            <h2 id="catalog-title">Course catalog</h2>
            <div class="toolbar" role="search" aria-label="Filter courses">
              <label class="visually-hidden" for="course-search">Search courses</label>
              <input id="course-search" class="input" type="search" placeholder="Search courses"
                [value]="search()" (input)="search.set($any($event.target).value)" />
              <label class="visually-hidden" for="course-category">Category</label>
              <select id="course-category" class="input" [value]="categoryFilter()"
                (change)="categoryFilter.set($any($event.target).value)">
                <option value="">All categories</option>
                @for (category of categories; track category) {
                  <option [value]="category">{{ category }}</option>
                }
              </select>
            </div>
          </div>
          <div class="courses">
            @for (course of filteredCourses(); track course.id) {
              <article class="acme-card acme-card--interactive course">
                <div class="acme-card__body">
                  <p class="caption">{{ course.category }}, {{ course.format.toLowerCase() }}, {{ duration(course) }}</p>
                  <h3><a [routerLink]="['/learning/courses', course.id]">{{ course.title }}</a></h3>
                  <p class="small muted">{{ course.description }}</p>
                </div>
                <div class="acme-card__footer">
                  <span class="caption">{{ totalsFor(course).completed }} of {{ totalsFor(course).enrolled }} complete</span>
                  @if (course.mandatory) {
                    <span class="badge badge-info"><app-status-icon variant="info" [size]="12" /> Mandatory</span>
                  }
                </div>
              </article>
            } @empty {
              <p class="empty-state">No courses match. Clear the search or pick another category.</p>
            }
          </div>
        </section>
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Learning data could not be loaded. Please try again.</p>
      } @else {
        <p class="loading">Loading learning…</p>
      }
    </div>
  `,
  styles: `
    .stats {
      display: grid;
      margin: 0;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
    }
    /* The hairline sits outside each cell, so whichever cells start a row
       have theirs clipped by the card. */
    .stat {
      display: grid;
      gap: var(--acme-space-1);
      align-content: start;
      padding: var(--acme-space-5);
      box-shadow: -1px -1px 0 var(--acme-color-border);
    }
    .stat dt { font-size: var(--acme-text-sm); color: var(--acme-color-text-muted); }
    .stat dd { margin: 0; }
    .stat .stat-value {
      font: 600 var(--acme-text-3xl) / var(--acme-leading-tight) var(--acme-font-sans);
      letter-spacing: var(--acme-tracking-tight);
      font-variant-numeric: tabular-nums;
    }
    .stat-note, .caption { font-size: var(--acme-text-xs); color: var(--acme-color-text-muted); }
    .panels { display: flex; flex-wrap: wrap; gap: var(--acme-space-6); }
    .panels > :first-child { flex: 1 1 min(400px, 100%); min-width: 0; }
    .panels > :last-child { flex: 1.4 1 min(480px, 100%); min-width: 0; }
    .takeaway { margin-top: var(--acme-space-4); }
    .list { list-style: none; margin: 0; padding: 0; display: grid; }
    .list li {
      display: flex;
      align-items: center;
      gap: var(--acme-space-3);
      padding: var(--acme-space-4) 0;
      border-top: 1px solid var(--acme-color-border);
      font-size: var(--acme-text-sm);
    }
    .list li:last-child { padding-bottom: 0; }
    .grow { flex: 1; display: grid; gap: 2px; min-width: 0; }
    .grow a { color: inherit; text-decoration: none; }
    .grow > a { padding-block: 2px; font-weight: 600; }
    .grow a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .catalog { display: grid; gap: var(--acme-space-4); }
    .catalog-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--acme-space-3);
    }
    .catalog-header .toolbar { flex: 0 1 33rem; }
    .catalog-header h2 { margin: 0; font-size: var(--acme-text-xl); }
    .courses {
      display: grid;
      gap: var(--acme-space-6);
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr));
    }
    .course { position: relative; }
    .course .acme-card__body { display: grid; gap: var(--acme-space-2); align-content: start; }
    .course h3 { margin: 0; font-size: var(--acme-text-md); line-height: var(--acme-leading-snug); }
    .course h3 a { color: var(--acme-color-text); text-decoration: none; }
    .course .acme-card__footer { justify-content: space-between; min-height: 48px; }
    /* Whole card is clickable through the title link. */
    .course h3 a::after { content: ''; position: absolute; inset: 0; }
    .course h3 a:focus-visible { outline: none; }
    .course:has(h3 a:focus-visible) { outline: 2px solid var(--acme-color-focus); outline-offset: 2px; }
  `,
  imports: [DatePipe, RouterLink, AvatarComponent, BarListComponent, StatusIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LearningOverviewComponent {
  private readonly courseService = inject(CourseService);
  private readonly enrollmentService = inject(EnrollmentService);
  private readonly employeeService = inject(EmployeeService);
  private readonly user = inject(AuthService).currentUser;

  readonly categories = COURSE_CATEGORIES;
  readonly duration = formatDuration;
  canManage = toSignal(inject(PermissionsService).hasPermission('ManageCourses'), { initialValue: false });
  canAssign = inject(PermissionsService).can('AssignTraining');
  private readonly ownId = computed(() => this.user()?.employeeId);
  private readonly access = inject(AccessScope);
  readonly orgWide = this.access.orgWide;

  /** Bound from the `?category=` query parameter. */
  category = input<string>('');
  categoryFilter = linkedSignal(() => this.category() ?? '');
  search = signal('');

  data = rxResource({
    stream: () =>
      forkJoin({
        courses: this.courseService.getCourses(),
        enrollments: this.enrollmentService.getEnrollments(),
        employees: this.employeeService.getEmployees(),
      }),
  });

  private readonly courses = computed(() => (this.data.hasValue() ? this.data.value().courses : []));
  private readonly enrollments = computed(() => (this.data.hasValue() ? this.data.value().enrollments : []));
  private readonly employeeNames = computed(
    () => new Map((this.data.hasValue() ? this.data.value().employees : []).map((e) => [e.id, `${e.firstName} ${e.lastName}`])),
  );
  /** Per course, for the whole company: counts only, as the API gives them. */
  private readonly totals = computed(
    () => new Map(this.courses().map((course) => [course.id, trainingTotals([course], this.enrollments())])),
  );
  readonly overall = computed(() => trainingTotals(this.courses(), this.enrollments()));

  activeCount = computed(() => this.overall().enrolled - this.overall().completed);
  private readonly overdue = computed(() =>
    this.enrollments()
      .filter((e) => isOverdue(e))
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')),
  );
  /** The list people act on: everyone's for those who assign training, your own otherwise. */
  overdueList = computed(() => {
    // Assigners chase the people in their scope; everyone also sees their own.
    const scope = this.access.of(this.data.hasValue() ? this.data.value().employees : []);
    return this.overdue().filter(
      (e) => e.employeeId === this.ownId() || (this.canAssign() && inScope(scope, e.employeeId)),
    );
  });
  mandatoryRate = computed(() => trainingTotals(this.courses().filter((c) => c.mandatory), this.enrollments()).rate);

  /** The mandatory course furthest from done: the one thing the chart is there to say. */
  private readonly furthestBehind = computed(() =>
    this.courses()
      .filter((course) => course.mandatory && this.totalsFor(course).enrolled && this.totalsFor(course).rate < 100)
      .sort((a, b) => this.totalsFor(a).rate - this.totalsFor(b).rate)[0],
  );

  behind = computed(() => {
    const course = this.furthestBehind();
    if (!course) return '';
    const due = this.enrollments()
      .filter((e) => e.courseId === course.id && e.status !== 'Completed' && (e.dueDate ?? '') >= daysFromToday(0))
      .map((e) => e.dueDate!)
      .sort()[0];
    return `${course.title} is the mandatory course furthest behind.${due ? ` The next deadline is ${formatDay(due)}.` : ''}`;
  });

  completionByCourse = computed<BarListItem[]>(() =>
    this.courses()
      .filter((course) => this.totalsFor(course).enrolled)
      .map((course) => ({
        label: course.title,
        value: this.totalsFor(course).rate,
        link: ['/learning/courses', course.id],
        highlight: course === this.furthestBehind(),
      }))
      .sort((a, b) => b.value - a.value),
  );

  filteredCourses = computed(() => {
    const term = this.search().trim().toLowerCase();
    const category = this.categoryFilter();
    return this.courses().filter(
      (course: Course) =>
        (!category || course.category === category) &&
        (!term || `${course.title} ${course.description}`.toLowerCase().includes(term)),
    );
  });

  totalsFor(course: Course) {
    return this.totals().get(course.id) ?? trainingTotals([course], this.enrollments());
  }

  employeeName(id: number): string {
    return this.employeeNames().get(id) ?? `Employee #${id}`;
  }

  courseTitle(id: number): string {
    return this.courses().find((c) => c.id === id)?.title ?? `Course #${id}`;
  }
}
