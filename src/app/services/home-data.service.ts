import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subscription, forkJoin, of } from 'rxjs';
import { QueueViewer, buildDecisionQueue } from '../pages/home/decision-queue';
import { BenefitElection, EnrollmentWindow } from '../infrastructure/types/benefits';
import { Candidate } from '../infrastructure/types/candidate';
import { SalaryChange } from '../infrastructure/types/compensation';
import { Course, Enrollment } from '../infrastructure/types/course';
import { DocumentRecord } from '../infrastructure/types/document';
import { Employee } from '../infrastructure/types/employee';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { Review, ReviewCycle } from '../infrastructure/types/performance';
import { Survey } from '../infrastructure/types/survey';
import { TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { AuthService } from './auth.service';
import { BenefitsService } from './benefits.service';
import { CandidateService } from './candidate.service';
import { CompensationService } from './compensation.service';
import { CourseService } from './course.service';
import { DocumentService } from './document.service';
import { EmployeeService } from './employee.service';
import { EnrollmentService } from './enrollment.service';
import { JourneyService } from './journey.service';
import { PerformanceService } from './performance.service';
import { PermissionsService } from './permissions.service';
import { SurveyService } from './survey.service';
import { TimeOffRequestService } from './time-off-request.service';

export type HomeData = {
  employees: Employee[];
  requests: TimeOffRequest[];
  candidates: Candidate[];
  enrollments: Enrollment[];
  courses: Course[];
  salaryChanges: SalaryChange[];
  reviews: Review[];
  cycles: ReviewCycle[];
  journeys: Journey[];
  tasks: JourneyTask[];
  documents: DocumentRecord[];
  surveys: Survey[];
  enrollmentWindows: EnrollmentWindow[];
  benefitElections: BenefitElection[];
};

/**
 * What Home shows and the app bar counts, loaded once for both. They used to
 * fetch the same fourteen lists each, and the count kept its first answer: it
 * went stale as soon as something was approved.
 */
@Injectable({ providedIn: 'root' })
export class HomeDataService {
  private readonly employeeService = inject(EmployeeService);
  private readonly timeOffRequestService = inject(TimeOffRequestService);
  private readonly candidateService = inject(CandidateService);
  private readonly courseService = inject(CourseService);
  private readonly enrollmentService = inject(EnrollmentService);
  private readonly compensationService = inject(CompensationService);
  private readonly performanceService = inject(PerformanceService);
  private readonly journeyService = inject(JourneyService);
  private readonly documentService = inject(DocumentService);
  private readonly surveyService = inject(SurveyService);
  private readonly benefitsService = inject(BenefitsService);
  private readonly user = inject(AuthService).currentUser;
  private readonly permissions = inject(PermissionsService);

  private readonly canApprove = this.permissions.can('ApproveTimeOff');
  private readonly canHire = this.permissions.can('ManageHiring');
  private readonly canAssign = this.permissions.can('AssignTraining');
  private readonly orgWide = this.permissions.can('OrgWideAccess');
  private readonly canDecidePay = this.permissions.can('ManageCompensation');
  private readonly canReview = this.permissions.can('ReviewPerformance');
  private readonly runsJourneys = this.permissions.can('ManageJourneys');
  private readonly managesDocuments = this.permissions.can('ManageDocuments');

  private readonly state = signal<HomeData | undefined>(undefined);
  /** The latest answer. Kept while a newer one loads, so Home doesn't blank out on every visit. */
  readonly data = this.state.asReadonly();
  /** The last load failed. Whatever was loaded before is still in `data`. */
  readonly failed = signal(false);
  private loading?: Subscription;

  readonly viewer = computed<QueueViewer>(() => ({
    canApprove: this.canApprove(),
    canHire: this.canHire(),
    canAssign: this.canAssign(),
    employeeId: this.user()?.employeeId,
    orgWide: this.orgWide(),
    canDecidePay: this.canDecidePay(),
    canReview: this.canReview(),
    runsJourneys: this.runsJourneys(),
    managesDocuments: this.managesDocuments(),
  }));

  /** Everything waiting on this user: the list on Home, and its length in the app bar. */
  readonly queue = computed(() => {
    const data = this.state();
    if (!data) return [];
    return buildDecisionQueue(
      data.requests,
      data.candidates,
      data.employees,
      data.enrollments,
      data.courses,
      data.salaryChanges,
      { reviews: data.reviews, cycles: data.cycles },
      { journeys: data.journeys, tasks: data.tasks },
      data.documents,
      data.surveys,
      { windows: data.enrollmentWindows, elections: data.benefitElections },
      this.viewer(),
    );
  });

  /** Starts afresh for whoever has just signed in: nothing of the last person's stays. */
  start() {
    this.state.set(undefined);
    this.refresh();
  }

  /** Loads unless a load is already on its way. */
  load() {
    if (!this.loading || this.loading.closed) this.refresh();
  }

  /** Loads again, dropping any load under way: it may predate a change just made. */
  refresh() {
    this.loading?.unsubscribe();
    this.failed.set(false);
    this.loading = this.fetch().subscribe({
      next: (data) => this.state.set(data),
      error: () => this.failed.set(true),
    });
  }

  private fetch(): Observable<HomeData> {
    return forkJoin({
      employees: this.employeeService.getEmployees(),
      requests: this.timeOffRequestService.getRequests(),
      // Only hiring roles may read candidates.
      candidates: this.canHire() ? this.candidateService.getCandidates() : of([]),
      enrollments: this.enrollmentService.getEnrollments(),
      courses: this.courseService.getCourses(),
      // Only HR decides pay, so only HR needs the proposals.
      salaryChanges: this.canDecidePay() ? this.compensationService.getSalaryChanges() : of([]),
      // Everyone may have a review of their own; the API sends only what they may see.
      reviews: this.performanceService.getReviews(),
      cycles: this.performanceService.getCycles(),
      // Journeys and tasks come back only for the people the viewer may see.
      journeys: this.journeyService.getJourneys(),
      tasks: this.journeyService.getTasks(),
      documents: this.documentService.getDocuments(),
      surveys: this.surveyService.getSurveys(),
      enrollmentWindows: this.benefitsService.getWindows(),
      // Your own choices: HR gets everyone's, which the queue filters to theirs.
      benefitElections: this.benefitsService.getElections(this.user()?.employeeId),
    });
  }
}
