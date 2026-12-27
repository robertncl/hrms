import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { DashboardComponent } from './dashboard.component';
import { EmployeeService } from '../services/employee.service';
import { TimeOffRequestService } from '../services/time-off-request.service';
import { CandidateService } from '../services/candidate.service';
import { CourseService } from '../services/course.service';
import { EnrollmentService } from '../services/enrollment.service';
import { HomeDataService } from '../services/home-data.service';
import { AuthService } from '../services/auth.service';
import { Employee } from '../infrastructure/types/employee';
import { TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { Candidate } from '../infrastructure/types/candidate';
import { Course, Enrollment } from '../infrastructure/types/course';
import { DemoRole, daysFromToday } from '../demo/demo-data';
import { User } from '../infrastructure/types/user';
import { grantRole } from 'src/testing/roles';
import { CompensationService } from '../services/compensation.service';
import { PerformanceService } from '../services/performance.service';
import { JourneyService } from '../services/journey.service';
import { DocumentService } from '../services/document.service';
import { SurveyService } from '../services/survey.service';
import { BenefitsService } from '../services/benefits.service';
import { BenefitElection, EnrollmentWindow } from '../infrastructure/types/benefits';
import { Survey } from '../infrastructure/types/survey';
import { DocumentRecord } from '../infrastructure/types/document';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { Review, ReviewCycle } from '../infrastructure/types/performance';
import { SalaryChange } from '../infrastructure/types/compensation';

describe('DashboardComponent', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  let mockTimeOffRequestService: { getRequests: jasmine.Spy; approveRequest: jasmine.Spy; rejectRequest: jasmine.Spy };
  let mockCandidateService: { getCandidates: jasmine.Spy };
  const currentUser = signal<User | null>(null);

  const employee = (id: number, position: Employee['position'], isAvailable = true): Employee => ({
    id, firstName: `First${id}`, lastName: `Last${id}`, email: '', position, level: 'Senior', isAvailable, profilePicture: '',
  });
  // First1 reports to a lead (9) who isn't in this list; the others report to nobody.
  const employees = [{ ...employee(1, 'Developer'), managerId: 9 }, employee(2, 'Developer', false), employee(3, 'QA')];
  // Built per test, after the clock is pinned (see beforeEach).
  let requests: TimeOffRequest[] = [];
  const buildRequests = (): TimeOffRequest[] => [
    { id: 1, employeeId: 1, startDate: daysFromToday(3), endDate: daysFromToday(4), type: 'Vacation', status: 'Pending' },
    { id: 2, employeeId: 2, startDate: daysFromToday(-1), endDate: daysFromToday(2), type: 'Sick Leave', status: 'Approved' },
    { id: 3, employeeId: 3, startDate: daysFromToday(30), endDate: daysFromToday(31), type: 'Vacation', status: 'Approved' },
  ];
  const candidate = (id: number, status: string, extra: Partial<Candidate> = {}): Candidate => ({
    id, firstName: 'C', lastName: `${id}`, email: '', position: 'QA', level: 'Junior', status, offerAccepted: false, ...extra,
  });
  const candidates = [
    candidate(1, 'CV evaluation'),
    candidate(2, 'CV evaluation'),
    candidate(3, 'Approved', { offerAccepted: true }),
    candidate(4, 'Rejected'),
    candidate(5, 'Approved', { offerAccepted: true, employeeId: 9 }),
  ];

  const enrollment = (id: number, status: Enrollment['status'], dueDate?: string): Enrollment => ({
    id, courseId: 1, employeeId: 1, assignedAt: '', completedModules: 0, status, progress: 0, ...(dueDate ? { dueDate } : {}),
  });
  let enrollments: Enrollment[] = [];
  const buildEnrollments = () => [
    enrollment(1, 'Completed', daysFromToday(-5)),
    enrollment(2, 'In progress', daysFromToday(-1)),
    enrollment(3, 'Not started', daysFromToday(5)),
    enrollment(4, 'Completed'),
  ];

  const courses: Course[] = [
    { id: 1, title: 'Security', category: 'Compliance', format: 'Video', durationHours: 1, description: '', mandatory: true, modules: ['a', 'b'] },
  ];

  const text = () => fixture.nativeElement.textContent as string;
  /** Empty unless a test needs pay proposals. */
  let salaryChanges: SalaryChange[] = [];
  /** Empty unless a test needs reviews. */
  let reviews: Review[] = [];
  let cycles: ReviewCycle[] = [];
  /** Empty unless a test needs onboarding. */
  let journeys: Journey[] = [];
  let journeyTasks: JourneyTask[] = [];
  /** Empty unless a test needs documents. */
  let documents: DocumentRecord[] = [];
  /** Empty unless a test needs surveys. */
  let surveys: Survey[] = [];
  /** Empty unless a test needs benefits. */
  let benefitWindows: EnrollmentWindow[] = [];
  let benefitElections: BenefitElection[] = [];
  let getSalaryChanges: jasmine.Spy;

  beforeEach(async () => {
    // The fixtures assume a Friday: the pending request (3–4 days out) lands on
    // next Monday–Tuesday and the sick leave (ends in 2 days) finishes on Sunday.
    // On other weekdays "next week" catches different requests.
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 9, 16, 12, 0, 0));
    requests = buildRequests();
    enrollments = buildEnrollments();
    salaryChanges = [];
    reviews = [];
    cycles = [];
    journeys = [];
    journeyTasks = [];
    documents = [];
    surveys = [];
    benefitWindows = [];
    benefitElections = [];
    getSalaryChanges = jasmine.createSpy('getSalaryChanges').and.callFake(() => of(salaryChanges));
    mockCandidateService = { getCandidates: jasmine.createSpy('getCandidates').and.returnValue(of(candidates)) };
    mockTimeOffRequestService = {
      getRequests: jasmine.createSpy('getRequests').and.returnValue(of(requests)),
      approveRequest: jasmine.createSpy('approveRequest').and.returnValue(of({})),
      rejectRequest: jasmine.createSpy('rejectRequest').and.returnValue(of({})),
    };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        { provide: EmployeeService, useValue: { getEmployees: () => of(employees) } },
        { provide: TimeOffRequestService, useValue: mockTimeOffRequestService },
        { provide: CandidateService, useValue: mockCandidateService },
        { provide: EnrollmentService, useValue: { getEnrollments: () => of(enrollments) } },
        { provide: CourseService, useValue: { getCourses: () => of(courses) } },
        { provide: EnrollmentService, useValue: { getEnrollments: () => of(enrollments) } },
        { provide: AuthService, useValue: { currentUser } },
        { provide: CompensationService, useValue: { getSalaryChanges: (...args: unknown[]) => getSalaryChanges(...args) } },
        { provide: PerformanceService, useValue: { getReviews: () => of(reviews), getCycles: () => of(cycles) } },
        { provide: JourneyService, useValue: { getJourneys: () => of(journeys), getTasks: () => of(journeyTasks) } },
        { provide: DocumentService, useValue: { getDocuments: () => of(documents) } },
        { provide: SurveyService, useValue: { getSurveys: () => of(surveys) } },
        { provide: BenefitsService, useValue: { getWindows: () => of(benefitWindows), getElections: () => of(benefitElections) } },
      ],
    }).compileComponents();

    render('HR Administrator');
  });

  afterEach(() => jasmine.clock().uninstall());

  /** Renders Home for someone signed in with `role`. */
  const render = (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    currentUser.set({ name: 'Alex Morgan', email: '', role, ...(employeeId ? { employeeId } : {}) });
    mockCandidateService.getCandidates.calls.reset();
    fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
  };
  const tabs = () => Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]') as NodeListOf<HTMLButtonElement>);
  const tabLabels = () => tabs().map((t) => t.textContent!.replace(/\s+/g, ' ').trim());
  const actionLabels = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.page-actions a') as NodeListOf<HTMLElement>).map((a) => a.textContent!.trim());

  it('should share one load, and its count, with the app bar', () => {
    const home = TestBed.inject(HomeDataService);
    const answer = new Subject<TimeOffRequest[]>();
    mockTimeOffRequestService.getRequests.and.returnValue(answer);
    mockTimeOffRequestService.getRequests.calls.reset();
    // What the shell does on sign-in, then Home opening while that is under way.
    home.start();
    expect(home.queue()).toEqual([]);
    render('HR Administrator');
    expect(mockTimeOffRequestService.getRequests).toHaveBeenCalledTimes(1);
    answer.next(requests);
    answer.complete();
    fixture.detectChanges();
    expect(home.queue().length).toBe(fixture.nativeElement.querySelectorAll('.row-item').length);
  });

  it('should count again after an approval', () => {
    const home = TestBed.inject(HomeDataService);
    const before = home.queue().length;
    mockTimeOffRequestService.getRequests.and.returnValue(of(requests.filter((r) => r.id !== 1)));
    (fixture.nativeElement.querySelector('.row-actions button') as HTMLButtonElement).click();
    expect(home.queue().length).toBe(before - 1);
  });

  it('should offer another try when Home does not load', () => {
    mockTimeOffRequestService.getRequests.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    TestBed.inject(HomeDataService).start();
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain("didn't load");
    mockTimeOffRequestService.getRequests.and.returnValue(of(requests));
    alert.querySelector('button')!.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.row-item').length).toBe(2);
  });

  it('should greet the signed-in user by first name', () => {
    expect(fixture.nativeElement.querySelector('h1').textContent).toMatch(/Good (morning|afternoon|evening), Alex/);
  });

  it('should list what needs a decision, with its cover impact', () => {
    const rows = fixture.nativeElement.querySelectorAll('.row-item');
    // One pending request plus one overdue course.
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('First1 Last1');
    expect(rows[0].textContent).toContain('Vacation');
    // The only other Developer is out on different days, so nothing collides.
    expect(rows[0].textContent).toContain('No clashes');
  });

  it('should flag a request that starts within a few days as a warning, with its glyph', () => {
    const badge = fixture.nativeElement.querySelector('.row-item .badge');
    expect(badge.textContent).toContain('Starts in 3 days');
    expect(badge.classList).toContain('badge-warning');
    // Status never relies on hue alone.
    expect(badge.querySelector('app-status-icon svg')).not.toBeNull();
  });

  it('should put overdue training in the queue', () => {
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>);
    const training = rows.find((row) => row.textContent!.includes('Training overdue'))!;
    expect(training).toBeTruthy();
    expect(training.textContent).toContain('Security');
    expect(training.querySelector('.badge')!.textContent).toContain('Overdue');
    expect(training.querySelector('.badge')!.classList).toContain('badge-critical');
  });

  it('should split the queue by kind with counted tabs', () => {
    expect(tabLabels()).toEqual(['All 2', 'Time off 1', 'Hiring 0', 'Training 1', 'Pay 0']);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');

    tabs()[3].click();
    fixture.detectChanges();

    expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
    const rows = fixture.nativeElement.querySelectorAll('.row-item');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Training overdue');
  });

  it('should move between tabs with the arrow keys', () => {
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');

    tabs()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    fixture.detectChanges();
    expect(tabs()[4].getAttribute('aria-selected')).toBe('true');
  });

  it('should say who is out today and why', () => {
    const alert = fixture.nativeElement.querySelector('.acme-alert');
    expect(alert.querySelector('.acme-alert__title').textContent).toContain('1 person is out today');
    expect(alert.textContent).toContain('First2 Last2 (sick leave until');
  });

  it('should say only who is out and until when to someone who is not told why', () => {
    mockTimeOffRequestService.getRequests.and.returnValue(of(requests.map(({ type: _, ...request }) => request)));
    TestBed.inject(HomeDataService).refresh();
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('.acme-alert') as HTMLElement;
    expect(alert.textContent).toContain('1 person is out today');
    expect(alert.textContent).toMatch(/First2 Last2 \(until \d+ \w+\)/);
    expect(fixture.nativeElement.querySelector('.timeline.week').textContent).not.toMatch(/vacation|sick/i);
  });

  it('should show who is out next week, marking what is still pending', () => {
    const bars = fixture.nativeElement.querySelectorAll('.timeline.week .t-bar');
    expect(bars.length).toBe(1);
    expect(bars[0].textContent).toContain('Waiting');
    expect(bars[0].classList).toContain('is-pending');
  });

  it('should break headcount down by position, highlighting the largest', () => {
    const labels = Array.from(fixture.nativeElement.querySelectorAll('.bars .b-label') as NodeListOf<HTMLElement>)
      .map((l) => l.textContent!.trim());
    const values = Array.from(fixture.nativeElement.querySelectorAll('.bars .b-value') as NodeListOf<HTMLElement>)
      .map((v) => v.textContent!.trim());
    expect(labels).toEqual(['Developers', 'Designers', 'QA', 'Managers']);
    expect(values).toEqual(['2', '0', '1', '0']);

    // Blue marks exactly one takeaway: the biggest group.
    const highlighted = fixture.nativeElement.querySelectorAll('.bars .meter > .is-highlight');
    expect(highlighted.length).toBe(1);
  });

  it('should count candidates per pipeline stage', () => {
    const cells = Array.from(fixture.nativeElement.querySelectorAll('.pipeline li') as NodeListOf<HTMLElement>)
      .map((li) => `${li.querySelector('span')!.textContent!.trim()} ${li.querySelector('strong')!.textContent!.trim()}`);
    expect(cells).toEqual(['New 2', 'Interview 0', 'Feedback 0', 'Offer 0', 'Onboarding 1']);
  });

  it('should approve a pending request and reload the figures', () => {
    mockTimeOffRequestService.getRequests.calls.reset();
    const approve = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((b) => b.textContent!.startsWith('Approve'))!;
    approve.click();

    expect(mockTimeOffRequestService.approveRequest).toHaveBeenCalledWith(1);
    expect(mockTimeOffRequestService.getRequests).toHaveBeenCalledTimes(1);

    fixture.detectChanges();
    const saved = fixture.nativeElement.querySelector('.acme-alert--success');
    expect(saved.textContent).toContain("Approved First1 Last1's vacation.");
  });

  describe('for other roles', () => {
    it('should show an employee only their own overdue training, with nothing to approve', () => {
      render('Employee', 1);

      const rows = fixture.nativeElement.querySelectorAll('.row-item');
      expect(rows.length).toBe(1);
      expect(rows[0].textContent).toContain('Training overdue');
      expect(tabLabels()).toEqual(['All 1', 'Training 1']);
      expect(fixture.nativeElement.querySelector('.row-item button')).toBeNull();
    });

    it('should let an employee request time off but not add people or see hiring', () => {
      render('Employee', 1);

      expect(actionLabels()).toEqual(['Request time off']);
      expect(fixture.nativeElement.querySelector('#pipeline-title')).toBeNull();
      // Candidates are off limits, so they are not even fetched.
      expect(mockCandidateService.getCandidates).not.toHaveBeenCalled();
      expect(text()).toContain('Waiting for approval');
    });

    it('should leave someone else\'s overdue training off an employee\'s queue', () => {
      render('Employee', 3);
      expect(fixture.nativeElement.querySelectorAll('.row-item').length).toBe(0);
      expect(text()).toContain('Nothing waiting on you');
    });

    it('should show a recruiter hiring but no time off or training decisions', () => {
      render('Recruiter');

      expect(tabLabels()).toEqual(['All 0', 'Hiring 0']);
      expect(actionLabels()).toEqual(['Add person']);
      expect(fixture.nativeElement.querySelector('#pipeline-title')).not.toBeNull();
      expect(mockCandidateService.getCandidates).toHaveBeenCalled();
    });

    it('should show a team lead time off approvals and the team\'s training, but not "Add person"', () => {
      render('Team Lead', 9);

      expect(tabLabels()).toEqual(['All 2', 'Time off 1', 'Hiring 0', 'Training 1']);
      expect(actionLabels()).toEqual(['Request time off']);
    });

    it("should keep another team's requests and training off a lead's queue", () => {
      // Nobody in the list reports to lead 5.
      render('Team Lead', 5);

      expect(tabLabels()).toEqual(['All 0', 'Time off 0', 'Hiring 0', 'Training 0']);
      expect(text()).toContain('Nothing waiting on you');
    });

    it('should show the learning coordinator overdue training for everyone', () => {
      render('Learning Coordinator');

      expect(tabLabels()).toEqual(['All 1', 'Training 1']);
    });
  });

  it('should say why when the API refuses an approval', () => {
    mockTimeOffRequestService.approveRequest.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 422, error: { message: 'This needs 2 days of vacation in 2026, and only 1 of 25 are left.' },
    })));
    const approve = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((b) => b.textContent!.startsWith('Approve'))!;
    approve.click();
    fixture.detectChanges();

    expect(text()).toContain('only 1 of 25 are left');
    expect(fixture.nativeElement.querySelector('.acme-alert--success')).toBeNull();
  });

  describe('pay proposals', () => {
    const change = (id: number, employeeId: number, baseSalary: number, status: SalaryChange['status'], effectiveDate: string): SalaryChange => ({
      id, employeeId, baseSalary, status, effectiveDate, currency: 'GBP', reason: status === 'Pending' ? 'Market adjustment' : 'New hire',
      ...(status === 'Pending' ? { proposedBy: 'Olivia Bennett' } : {}),
    });

    beforeEach(() => {
      salaryChanges = [
        change(1, 3, 50_000, 'Approved', daysFromToday(-400)),
        change(2, 3, 53_000, 'Pending', daysFromToday(20)),
      ];
    });

    it('should put a proposed raise in HR\'s queue, with how much it moves pay', () => {
      render('HR Administrator');

      expect(tabLabels()).toEqual(['All 3', 'Time off 1', 'Hiring 0', 'Training 1', 'Pay 1']);
      const row = Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
        .find((r) => r.textContent!.includes('Market adjustment'))!;
      expect(row.textContent).toContain('First3 Last3');
      expect(row.textContent).toContain('£50,000 to £53,000 (+6.0%), proposed by Olivia Bennett.');
      expect(row.querySelector('a[href="/compensation/3"]')).not.toBeNull();
    });

    it('should flag a proposal that takes effect within a week', () => {
      salaryChanges[1] = { ...salaryChanges[1], effectiveDate: daysFromToday(4) };
      render('HR Administrator');

      const row = Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
        .find((r) => r.textContent!.includes('Market adjustment'))!;
      expect(row.querySelector('.badge')!.textContent).toContain('Starts in 4 days');
    });

    it('should not ask anyone but HR for pay proposals', () => {
      getSalaryChanges.calls.reset();
      render('Team Lead', 9);
      expect(getSalaryChanges).not.toHaveBeenCalled();
      expect(tabLabels()).not.toContain('Pay 0');
    });
  });

  describe('reviews', () => {
    beforeEach(() => {
      cycles = [{ id: 2, name: 'Year-end', periodStart: daysFromToday(-180), periodEnd: daysFromToday(10), selfReviewDue: daysFromToday(2), managerReviewDue: daysFromToday(20), status: 'Open' }];
      const done = { rating: 4 as const, highlights: '', growth: '', submittedAt: daysFromToday(-1), author: 'Olivia Bennett' };
      reviews = [
        { id: 1, cycleId: 2, employeeId: 1, stage: 'Self review' },
        { id: 2, cycleId: 2, employeeId: 2, stage: 'Manager review', self: done },
        { id: 3, cycleId: 2, employeeId: 3, stage: 'Shared', self: done, manager: done },
      ];
    });
    const reviewRows = () => Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
      .filter((r) => r.textContent!.includes('Year-end'))
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim());

    it('should ask a person for their self review, flagged when it is due soon', () => {
      render('Employee', 1);
      expect(tabLabels()).toContain('Reviews 1');
      const [row] = reviewRows();
      expect(row).toContain('Year-end, your self review');
      expect(row).toContain('Due in 2 days');
    });

    it('should ask a person to read a review shared with them', () => {
      render('Employee', 3);
      expect(reviewRows()[0]).toContain('Olivia Bennett has shared your review.');
    });

    it("should ask a reviewer for their reports' reviews, and leave the tab out when nothing waits", () => {
      render('Team Lead', 9);
      // First2 reports to nobody in this fixture, so scope comes from the fixture's managers.
      expect(reviewRows().some((r) => r.includes('review to write'))).toBeFalse();
      render('HR Administrator');
      expect(reviewRows().filter((r) => r.includes('review to write')).length).toBe(1);

      cycles = [{ ...cycles[0], status: 'Closed' }];
      render('HR Administrator');
      expect(tabLabels().some((t) => t.startsWith('Reviews'))).toBeFalse();
    });
  });

  describe('onboarding tasks', () => {
    beforeEach(() => {
      journeys = [{ id: 1, employeeId: 2, kind: 'Onboarding', date: daysFromToday(-20), status: 'Active' }];
      const task = (id: number, owner: JourneyTask['owner'], due: number, done = false): JourneyTask =>
        ({ id, journeyId: 1, employeeId: 2, title: `${owner} task ${id}`, owner, dueDate: daysFromToday(due), ...(done ? { doneAt: 'x' } : {}) });
      journeyTasks = [task(1, 'HR', -2), task(2, 'Employee', 3), task(3, 'Employee', 30), task(4, 'Employee', -5, true)];
    });
    const taskRows = () => Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
      .filter((r) => r.textContent!.includes('task'))
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim());

    it("should list a person's own tasks due this week", () => {
      render('Employee', 2);
      expect(tabLabels()).toContain('Tasks 1');
      expect(taskRows()[0]).toContain('Your onboarding, 1 task for you');
      expect(taskRows()[0]).toContain('Due this week');
    });

    it("should list HR's late tasks for whoever runs journeys", () => {
      render('Recruiter');
      expect(taskRows()[0]).toContain('Onboarding, 1 task for you');
      expect(taskRows()[0]).toContain('1 overdue');
    });

    it('should leave the tab out when nothing is due', () => {
      render('Employee', 3);
      expect(tabLabels().some((t) => t.startsWith('Tasks'))).toBeFalse();
    });
  });

  describe('documents', () => {
    beforeEach(() => {
      const doc = (id: number, extra: Partial<DocumentRecord>): DocumentRecord =>
        ({ id, title: `Doc ${id}`, fileName: 'x.pdf', category: 'Policy', mimeType: 'application/pdf', size: 1, uploadedAt: '', uploadedBy: '', ...extra });
      documents = [
        doc(1, { title: 'Code of conduct', requiresAcknowledgement: true, acknowledgements: [{ employeeId: 3, at: 'x' }] }),
        doc(2, { title: 'Expenses policy' }),
        doc(3, { employeeId: 1, category: 'Identity', title: 'Passport', expiresAt: daysFromToday(5) }),
        doc(4, { employeeId: 3, category: 'Certificate', title: 'First aid', expiresAt: daysFromToday(90) }),
      ];
    });
    const docRows = () => Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
      .filter((t) => /Policy to acknowledge|Passport|First aid/.test(t));

    it('should ask people to acknowledge policies, and warn them of their own lapsing documents', () => {
      render('Employee', 1);
      expect(docRows().length).toBe(2);
      // Lapsing soon is urgent, so it comes first.
      expect(docRows()[0]).toContain('Identity: Passport');
      expect(docRows()[0]).toContain('Expires in 5 days');
      expect(docRows()[1]).toContain('Policy to acknowledge: Code of conduct');
    });

    it('should not ask again once acknowledged, and leave others\' documents to HR', () => {
      render('Employee', 3);
      expect(docRows()).toEqual([]);
      render('HR Administrator');
      expect(docRows().map((r) => r.includes('Passport'))).toEqual([true]);
    });
  });

  describe('surveys', () => {
    beforeEach(() => {
      const survey = (id: number, extra: Partial<Survey>): Survey => ({
        id, title: `Survey ${id}`, questions: [{ id: 'q1', kind: 'scale', text: 'x' }], audience: 'Everyone', status: 'Open',
        closesAt: daysFromToday(2), createdBy: 'HR', responded: false, ...extra,
      });
      surveys = [survey(1, { title: 'Q4 pulse' }), survey(2, { responded: true }), survey(3, { status: 'Closed' })];
    });
    const surveyRows = () => Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim()).filter((t) => t.includes('Survey:'));

    it('should ask people to answer open surveys they have not answered', () => {
      render('Employee', 1);
      expect(surveyRows().length).toBe(1);
      expect(surveyRows()[0]).toContain('Survey: Q4 pulse');
      expect(surveyRows()[0]).toContain('Closes in 2 days');
    });

    it('should not ask someone outside the directory', () => {
      render('Recruiter');
      expect(surveyRows()).toEqual([]);
    });
  });

  describe('benefits', () => {
    const benefitRows = () => Array.from(fixture.nativeElement.querySelectorAll('.row-item') as NodeListOf<HTMLElement>)
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim()).filter((t) => t.includes('Benefits:'));

    it('should remind people during an open window until they have made a choice in it', () => {
      benefitWindows = [{ id: 2, name: '2027 open enrollment', opensAt: daysFromToday(-3), closesAt: daysFromToday(2), effectiveFrom: daysFromToday(20) }];
      render('Employee', 1);
      expect(benefitRows()[0]).toContain('Benefits: 2027 open enrollment');
      expect(benefitRows()[0]).toContain('Closes in 2 days');

      benefitElections = [{ id: 1, employeeId: 1, category: 'Dental', effectiveFrom: daysFromToday(20), submittedAt: daysFromToday(0), reason: '2027 open enrollment' }];
      render('Employee', 1);
      expect(benefitRows()).toEqual([]);
    });

    it('should ask a new joiner with nothing chosen to choose in their first month', () => {
      employees[0] = { ...employees[0], startDate: daysFromToday(-10) };
      render('Employee', 1);
      expect(benefitRows()[0]).toContain('Benefits: choose yours');
      expect(benefitRows()[0]).toContain('20 days left');
      employees[0] = { ...employees[0], startDate: undefined };
    });
  });
});
