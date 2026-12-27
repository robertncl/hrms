import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { IMAGE_LOADER } from '@angular/common';
import { Router, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { EmployeeDetailsComponent } from './employee-details.component';
import { ProjectService } from 'src/app/services/project.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { TimeOffRequestService } from 'src/app/services/time-off-request.service';
import { Employee } from 'src/app/infrastructure/types/employee';
import { Project } from 'src/app/infrastructure/types/project';
import { imageLoader } from 'src/app/app.config';
import { CourseService } from 'src/app/services/course.service';
import { EnrollmentService } from 'src/app/services/enrollment.service';
import { Course, Enrollment } from 'src/app/infrastructure/types/course';
import { signal } from '@angular/core';
import { AuthService } from 'src/app/services/auth.service';
import { User } from 'src/app/infrastructure/types/user';
import { TimeOffRequest } from 'src/app/infrastructure/types/time-off-request.type';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { formatLongDate } from 'src/app/shared/functions/tenure';
import { LeaveBalanceService } from 'src/app/services/leave-balance.service';
import { LeaveBalance } from 'src/app/shared/functions/leave';
import { CompensationService } from 'src/app/services/compensation.service';
import { JourneyService } from 'src/app/services/journey.service';
import { DocumentService } from 'src/app/services/document.service';
import { DocumentRecord } from 'src/app/infrastructure/types/document';
import { PerformanceService } from 'src/app/services/performance.service';
import { Goal } from 'src/app/infrastructure/types/performance';
import { ConfirmationDialogComponent } from 'src/app/shared/components/confirmation-dialog.component';
import { SalaryChange, StockGrant } from 'src/app/infrastructure/types/compensation';

describe('EmployeeDetailsComponent', () => {
  let component: EmployeeDetailsComponent;
  let fixture: ComponentFixture<EmployeeDetailsComponent>;

  const mockEmployee: Employee = {
    id: 1,
    firstName: 'John',
    lastName: 'Doe',
    email: 'john.doe@example.com',
    position: 'Developer',
    level: 'Senior',
    isAvailable: true,
    profilePicture: 'john.png',
    startDate: '2023-03-01',
    location: 'Lisbon',
    managerId: 5,
    phone: '+44 20 7946 0101',
    personalEmail: 'john@example.com',
    department: 'Engineering',
    jobTitle: 'Staff Engineer',
  };
  const balances: LeaveBalance[] = [
    { employeeId: 1, year: 2026, type: 'Vacation', entitlement: 25, taken: 5, pending: 3, remaining: 17 },
    { employeeId: 1, year: 2026, type: 'Sick Leave', entitlement: 10, taken: 0, pending: 0, remaining: 10 },
    { employeeId: 1, year: 2026, type: 'Other', entitlement: 3, taken: 3, pending: 0, remaining: 0 },
  ];
  const goal = (id: number, title: string, status: Goal['status'], dueDate: string) =>
    ({ id, employeeId: 1, title, status, dueDate, progress: 40 }) as Goal;
  const getGoals = jasmine.createSpy('getGoals').and.returnValue(of([
    goal(1, 'Ship the importer', 'At risk', '2099-06-30'),
    goal(2, 'Mentor a new starter', 'On track', '2099-03-31'),
  ]));
  const deleteEmployee = jasmine.createSpy('deleteEmployee');
  const approveRequest = jasmine.createSpy('approveRequest');
  const getBalances = jasmine.createSpy('getBalances').and.returnValue(of(balances));
  // John is paid in euros (Lisbon), below the €74,000–€100,000 band, with a raise waiting.
  const salaryChanges: SalaryChange[] = [
    { id: 1, employeeId: 1, effectiveDate: '2023-03-01', baseSalary: 60_000, currency: 'EUR', reason: 'New hire', status: 'Approved' },
    { id: 2, employeeId: 1, effectiveDate: '2099-01-01', baseSalary: 76_000, currency: 'EUR', reason: 'Market adjustment', status: 'Pending' },
  ];
  const grants: StockGrant[] = [{
    id: 1, employeeId: 1, kind: 'RSUs', grantDate: '2023-03-01', shares: 480, vestingStart: '2023-03-01',
    vestingMonths: 12, cliffMonths: 0, exercisedShares: 0,
  }];
  const compensation = {
    getSalaryChanges: jasmine.createSpy('getSalaryChanges').and.returnValue(of(salaryChanges)),
    getPayBands: () => of([{ id: 1, position: 'Developer', level: 'Senior', currency: 'EUR', min: 74_000, max: 100_000 }]),
    getGrants: () => of(grants),
    getSharePrices: () => of([{ id: 1, effectiveDate: '2020-01-01', pricePerShare: 5 }]),
  };
  const manager: Employee = {
    ...mockEmployee, id: 5, firstName: 'Olivia', lastName: 'Bennett', position: 'Manager', level: 'Lead', managerId: undefined,
  };
  const report: Employee = { ...mockEmployee, id: 7, firstName: 'Ann', lastName: 'Report', managerId: 1 };
  const currentUser = signal<User | null>(null);
  let requests: TimeOffRequest[] = [];

  const mockProjects: Project[] = [
    { id: 1, name: 'Project A', description: '', image: 'a.png', employees: [1], subProjectIds: [] },
    { id: 2, name: 'Project B', description: '', image: 'b.png', employees: [1], subProjectIds: [] },
  ];

  const course = (id: number, title: string): Course => ({
    id, title, category: 'Compliance', format: 'Video', durationHours: 1, description: '', mandatory: true, modules: ['a', 'b'],
  });
  const enrollments: Enrollment[] = [
    { id: 1, courseId: 1, employeeId: 1, assignedAt: '', completedModules: 2, status: 'Completed', progress: 100, completedAt: '2026-01-10' },
    { id: 2, courseId: 2, employeeId: 1, assignedAt: '', completedModules: 1, status: 'In progress', progress: 50, dueDate: '2000-01-01' },
  ];
  const mockEnrollmentService = {
    getEnrollmentsByEmployee: jasmine.createSpy('getEnrollmentsByEmployee').and.returnValue(of(enrollments)),
  };

  const mockProjectService = {
    getProjectsByEmployeeId: jasmine.createSpy('getProjectsByEmployeeId').and.returnValue(of(mockProjects)),
    getProject: jasmine.createSpy('getProject').and.callFake((id: number) =>
      of(mockProjects.find((project) => project.id === id)),
    ),
  };

  beforeEach(async () => {
    mockProjectService.getProjectsByEmployeeId.calls.reset();
    mockProjectService.getProjectsByEmployeeId.and.returnValue(of(mockProjects));
    mockEnrollmentService.getEnrollmentsByEmployee.calls.reset();
    mockEnrollmentService.getEnrollmentsByEmployee.and.returnValue(of(enrollments));
    getBalances.calls.reset();
    getGoals.calls.reset();
    deleteEmployee.calls.reset();
    deleteEmployee.and.returnValue(of(undefined));
    approveRequest.calls.reset();
    approveRequest.and.returnValue(of(undefined));

    await TestBed.configureTestingModule({
      imports: [EmployeeDetailsComponent, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: ProjectService, useValue: mockProjectService },
        { provide: EmployeeService, useValue: { getEmployees: () => of([mockEmployee, manager, report]), deleteEmployee } },
        { provide: TimeOffRequestService, useValue: { getRequests: () => of(requests), approveRequest } },
        { provide: AuthService, useValue: { currentUser } },
        { provide: EnrollmentService, useValue: mockEnrollmentService },
        { provide: LeaveBalanceService, useValue: { getBalances } },
        { provide: PerformanceService, useValue: { getGoals } },
        { provide: CompensationService, useValue: compensation },
        { provide: DocumentService, useValue: { getDocuments: () => of([
          { id: 9, employeeId: 1, title: 'Passport', fileName: 'p.pdf', category: 'Identity', mimeType: 'application/pdf', size: 1, uploadedAt: '2026-01-01', uploadedBy: 'x', expiresAt: '2000-01-01' },
        ]) } },
        { provide: JourneyService, useValue: {
          getJourneys: () => of([{ id: 4, employeeId: 1, kind: 'Offboarding', date: '2099-01-31', status: 'Active' }]),
          getTasks: () => of([
            { id: 1, journeyId: 4, employeeId: 1, title: 'a', owner: 'HR', dueDate: '2000-01-01' },
            { id: 2, journeyId: 4, employeeId: 1, title: 'b', owner: 'HR', dueDate: '2099-01-01', doneAt: '2026-01-01' },
          ]),
        } },
        {
          provide: CourseService,
          useValue: { getCourses: () => of([course(1, 'Security'), course(2, 'Privacy')]) },
        },
        { provide: IMAGE_LOADER, useValue: imageLoader },
      ],
    }).compileComponents();

    requests = [];
    render('HR Administrator');
  });

  /** Renders `employee`'s profile for someone signed in with `role`. */
  const render = (role: DemoRole, viewerEmployeeId?: number, employee = mockEmployee) => {
    grantRole(role);
    currentUser.set({ name: 'Viewer', email: '', role, ...(viewerEmployeeId ? { employeeId: viewerEmployeeId } : {}) });
    fixture = TestBed.createComponent(EmployeeDetailsComponent);
    component = fixture.componentInstance;
    component.employee = employee;
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const detail = (term: string) => {
    const dt = Array.from(el().querySelectorAll('dt')).find((d) => d.textContent!.trim() === term);
    return dt?.nextElementSibling?.textContent!.replace(/\s+/g, ' ').trim();
  };

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should fetch the projects for the given employee on init', () => {
    expect(mockProjectService.getProjectsByEmployeeId).toHaveBeenCalledWith(mockEmployee.id);
  });

  it('should render the employee details', () => {
    const text = fixture.debugElement.nativeElement.textContent;
    expect(text).toContain(mockEmployee.firstName);
    expect(text).toContain(mockEmployee.lastName);
    expect(text).toContain(mockEmployee.position);
  });

  it('should render a row per project returned by the service', () => {
    const rows = fixture.debugElement.nativeElement.querySelectorAll('.project-row');
    expect(rows.length).toBe(mockProjects.length);
    expect(rows[0].textContent).toContain('Project A');
  });

  it('should say in words whether they are in', () => {
    expect(el().querySelector('.availability')!.textContent!.trim()).toBe('Available today.');
  });

  it('should say why they are away only when the API says so', async () => {
    const absence: TimeOffRequest = { id: 3, employeeId: 1, startDate: '2000-01-01', endDate: '2099-12-31', type: 'Sick Leave', status: 'Approved' };
    const { type: _, ...untold } = absence;
    const shown = async (request: TimeOffRequest) => {
      requests = [request];
      render('Employee', 7, { ...mockEmployee, isAvailable: false });
      await fixture.whenStable();
      fixture.detectChanges();
      return el().querySelector('.availability')!.textContent!.trim();
    };
    expect(await shown(absence)).toBe('Away: sick leave until 31 Dec.');
    expect(await shown(untold)).toBe('Away until 31 Dec.');
    expect(el().querySelector('.time-rows')!.textContent).toContain('Away,');
    expect(el().textContent).not.toMatch(/sick/i);
    requests = [];
  });

  it("should list the employee's training, overdue first", async () => {
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockEnrollmentService.getEnrollmentsByEmployee).toHaveBeenCalledWith(mockEmployee.id);
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.learning-row') as NodeListOf<HTMLElement>);
    expect(rows.map((row) => row.querySelector('a')!.textContent!.trim())).toEqual(['Privacy', 'Security']);
    expect(rows[0].querySelector('.badge')!.textContent).toContain('Overdue');
    expect(rows[1].textContent).toContain('Finished 10 Jan');

    const card = fixture.nativeElement.querySelector('[aria-labelledby="learning-title"]');
    expect(card.textContent).toContain('1 of 2 complete');
  });

  describe('details', () => {
    it('should show location, start date with tenure, and the reporting line', () => {
      expect(detail('Location')).toBe('Lisbon');
      expect(detail('Started')).toContain(formatLongDate('2023-03-01'));
      expect(detail('Started')).toMatch(/\(\d+ years?/);
      expect(detail('Reports to')).toBe('Olivia Bennett');
      expect(el().querySelector('a[href="/employees/details/5"]')).not.toBeNull();
      expect(detail('Direct reports')).toBe('Ann Report');
    });

    it('should leave out direct reports for someone nobody reports to', () => {
      render('HR Administrator', undefined, report);
      expect(detail('Direct reports')).toBeUndefined();
      expect(detail('Reports to')).toBe('John Doe');
    });

    it('should reload when moving to another profile in place', () => {
      mockProjectService.getProjectsByEmployeeId.calls.reset();
      component.employee = manager;
      fixture.detectChanges();

      expect(mockProjectService.getProjectsByEmployeeId).toHaveBeenCalledWith(5);
      expect(el().querySelector('h1')!.textContent).toContain('Olivia Bennett');
      expect(detail('Direct reports')).toBe('John Doe');
    });
  });

  describe('private details', () => {
    it('should show HR the private details', () => {
      expect(el().textContent).toContain('Private details');
      expect(detail('Phone')).toBe('+44 20 7946 0101');
      expect(detail('Personal email')).toBe('john@example.com');
    });

    it('should show people their own private details', () => {
      render('Employee', 1);
      expect(detail('Phone')).toBe('+44 20 7946 0101');
      expect(el().textContent).toContain('Only you and HR see these');
    });

    it("should hide someone else's private details from a team lead", () => {
      render('Team Lead', 5);
      expect(el().textContent).not.toContain('Private details');
      expect(detail('Phone')).toBeUndefined();
    });
  });

  describe('by role', () => {
    const pending: TimeOffRequest = {
      id: 9, employeeId: 1, startDate: '2099-01-02', endDate: '2099-01-03', type: 'Vacation', status: 'Pending',
    };

    it('should offer "Edit details" to roles that can edit people', () => {
      expect(el().querySelector('a[href="/employees/edit/1"]')).not.toBeNull();
      render('Team Lead', 5);
      expect(el().querySelector('a[href="/employees/edit/1"]')).not.toBeNull();
      render('Employee', 1);
      expect(el().querySelector('a[href="/employees/edit/1"]')).toBeNull();
    });

    it('should let an approver decide a pending request from the profile', () => {
      requests = [pending];
      render('Team Lead', 5);
      expect(el().querySelector('.pending')).not.toBeNull();
      expect(el().textContent).toContain('Waiting on you');
    });

    it('should confirm an approval, and clear the request', () => {
      requests = [pending];
      render('Team Lead', 5);
      requests = [{ ...pending, status: 'Approved' }];
      (el().querySelector('.pending .btn-primary') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(approveRequest).toHaveBeenCalledWith(9);
      expect(el().querySelector('.pending')).toBeNull();
      expect(el().querySelector('.acme-alert--success')!.textContent).toContain('Approved vacation for John Doe');
    });

    it('should say why an approval was refused, and keep the request', () => {
      requests = [pending];
      approveRequest.and.returnValue(throwError(() => ({ error: { message: 'Not enough leave left.' } })));
      render('Team Lead', 5);
      (el().querySelector('.pending .btn-primary') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(el().querySelector('[role="alert"]')!.textContent).toContain('Not enough leave left.');
      expect((el().querySelector('.pending .btn-primary') as HTMLButtonElement).disabled).toBeFalse();
    });

    it("should show a person their own pending request as waiting, with nothing to decide", () => {
      requests = [pending];
      render('Employee', 1);
      expect(el().querySelector('.pending')).toBeNull();
      expect(el().textContent).toContain('Waiting for approval');
    });
  });

  describe('goals', () => {
    const titles = () => Array.from(el().querySelectorAll('.goal-row strong')).map((t) => t.textContent!.trim());

    it('should list them soonest due first, with a labelled status', () => {
      expect(titles()).toEqual(['Mentor a new starter', 'Ship the importer']);
      const badge = el().querySelectorAll('.goal-row .badge')[1];
      expect(badge.textContent!.trim()).toBe('At risk');
      expect(badge.querySelector('svg')).not.toBeNull();
    });

    it("should be there for the person and their lead, and not asked for otherwise", () => {
      render('Employee', 1);
      expect(titles().length).toBe(2);
      render('Team Lead', 5);
      expect(titles().length).toBe(2);

      getGoals.calls.reset();
      render('Employee', 7);
      expect(getGoals).not.toHaveBeenCalled();
      expect(el().querySelector('#goals-title')).toBeNull();
    });
  });

  describe('removing someone', () => {
    const button = () => Array.from(el().querySelectorAll('button')).find((b) => b.textContent!.includes('Remove person'));

    it('should be offered to HR only', () => {
      expect(button()).toBeDefined();
      render('Team Lead', 5);
      expect(button()).toBeUndefined();
    });

    it('should ask first, then remove them and go back to People', async () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      await component.confirmRemoval();
      expect(component.confirmDialog).toBe(ConfirmationDialogComponent);
      expect(component.confirmInputs['title']).toBe('Remove John Doe?');
      expect(deleteEmployee).not.toHaveBeenCalled();

      (component.confirmInputs['onConfirm'] as () => void)();
      expect(deleteEmployee).toHaveBeenCalledWith(1);
      expect(navigate).toHaveBeenCalledWith(['/employees/list']);
    });

    it('should drop the dialog when it closes', async () => {
      await component.confirmRemoval();
      (component.confirmInputs['onClose'] as () => void)();
      expect(component.confirmDialog).toBeNull();
      expect(deleteEmployee).not.toHaveBeenCalled();
    });

    it('should render the dialog without a manual change detection pass', async () => {
      fixture.autoDetectChanges();
      await component.confirmRemoval();
      await fixture.whenStable();
      const dialog = el().querySelector('app-confirmation-dialog dialog')!;
      expect(dialog.textContent).toContain('Remove John Doe?');
      expect(dialog.textContent).toContain("You can't undo it");
    });

    it('should stay put and say why when the API refuses', async () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate');
      deleteEmployee.and.returnValue(throwError(() => ({ error: { message: 'John still leads a team.' } })));
      await component.confirmRemoval();
      (component.confirmInputs['onConfirm'] as () => void)();
      fixture.detectChanges();
      expect(navigate).not.toHaveBeenCalled();
      expect(el().querySelector('[role="alert"]')!.textContent).toContain('John still leads a team.');
    });
  });

  describe('org structure', () => {
    it('should lead with the job title and link the department to its people', () => {
      const meta = el().querySelector('h1')!.parentElement!;
      expect(meta.textContent!.replace(/\s+/g, ' ')).toContain('Staff Engineer in Engineering. Available today.');
      const link = el().querySelector('a[href="/employees?department=Engineering"]')!;
      expect(link.textContent!.trim()).toBe('Engineering');
      expect(detail('Role')).toBe('Developer, senior');
      expect(detail('Department')).toBe('Engineering');
    });

    it('should fall back to level and role for someone without a job title', () => {
      render('HR Administrator', undefined, { ...mockEmployee, jobTitle: undefined, department: undefined });
      expect(el().textContent).toContain('Senior developer');
      expect(detail('Department')).toBe('—');
      expect(el().querySelector('a[href^="/employees?department"]')).toBeNull();
    });
  });

  describe('leave balances', () => {
    const shown = () =>
      Array.from(el().querySelectorAll('.balances dt')).map((term) =>
        `${term.textContent!.trim()}: ${term.nextElementSibling!.textContent!.replace(/\s+/g, ' ').trim()}`);

    it('should show HR what the person has left per leave type', () => {
      expect(getBalances).toHaveBeenCalledWith(1);
      expect(shown()).toEqual([
        'Vacation: 17 of 25 days, 3 waiting',
        'Sick leave: 10 of 10 days',
        'Personal: 0 of 3 days',
      ]);
    });

    it('should show people their own balances and a lead those of their reports', () => {
      render('Employee', 1);
      expect(shown().length).toBe(3);

      render('Team Lead', 5);
      expect(shown().length).toBe(3);
    });

    it("should not ask for a colleague's balances", () => {
      getBalances.calls.reset();
      render('Employee', 7);
      expect(getBalances).not.toHaveBeenCalled();
      expect(el().querySelector('.balances')).toBeNull();
    });

    it('should count time off in working days where the person works', () => {
      // Fri 2 – Mon 5 Oct 2026 in Lisbon: a weekend, and Republic Day on the Monday.
      requests = [{ id: 3, employeeId: 1, startDate: '2026-10-02', endDate: '2026-10-05', type: 'Vacation', status: 'Approved' }];
      render('HR Administrator');
      expect(el().querySelector('.time-rows')!.textContent).toContain('1 day');
    });
  });

  describe('for a lead looking at someone outside their team', () => {
    const pending: TimeOffRequest = {
      id: 9, employeeId: 1, startDate: '2099-01-02', endDate: '2099-01-03', type: 'Vacation', status: 'Pending',
    };

    it('should offer neither Edit nor a decision, and no balances', () => {
      requests = [pending];
      getBalances.calls.reset();
      // Ann (7) reports to John, not the other way round.
      render('Team Lead', 7);

      expect(el().querySelector('a[href="/employees/edit/1"]')).toBeNull();
      expect(el().querySelector('.pending')).toBeNull();
      expect(getBalances).not.toHaveBeenCalled();
    });
  });

  describe('pay and equity', () => {
    const card = () => el().querySelector('[aria-labelledby="pay-title"]') as HTMLElement | null;

    it('should show HR the salary, where it sits in the band, equity and any waiting raise', () => {
      expect(detail('Base salary')).toBe('€60,000 a year Below band');
      expect(detail('Equity vested')).toBe('$2,400 (480 shares)');
      expect(detail('Proposed')).toMatch(/^€76,000 from 1 Jan.*, waiting for HR$/);
      expect(card()!.querySelector('a[href="/compensation/1"]')).not.toBeNull();
    });

    it('should show people their own pay', () => {
      render('Employee', 1);
      expect(card()).not.toBeNull();
      expect(card()!.textContent).toContain('Only you, your leads and HR see this.');
    });

    it('should show a lead the pay of the people who report to them', () => {
      render('Team Lead', 5);
      expect(card()).not.toBeNull();
    });

    it("should not even ask for a colleague's pay", () => {
      compensation.getSalaryChanges.calls.reset();
      render('Employee', 7);
      expect(card()).toBeNull();
      expect(compensation.getSalaryChanges).not.toHaveBeenCalled();

      // Nor for a lead's own manager.
      render('Team Lead', 7);
      expect(card()).toBeNull();
    });
  });

  it('should link to the person in the org chart', () => {
    expect(el().querySelector('a[href="/employees/org?focus=1"]')!.textContent).toContain('See in org chart');
  });

  it('should show a journey under way, with its progress', () => {
    const card = el().querySelector('[aria-labelledby="journey-title"]')!;
    expect(card.querySelector('h2')!.textContent).toBe('Offboarding');
    expect(card.textContent!.replace(/\s+/g, ' ')).toContain('Leaves 31 Jan 2099. 1 of 2 tasks done, 1 overdue');
    expect(card.querySelector('a[href="/journeys/4"]')).not.toBeNull();
  });

  it("should not show the previous person's documents after moving to another profile", () => {
    const late = new Subject<DocumentRecord[]>();
    spyOn(TestBed.inject(DocumentService), 'getDocuments').and.returnValue(late);
    // John opens his own profile; his documents are still on their way...
    render('Employee', 1);
    // ...when he moves on to a colleague's, whose documents he can't see.
    component.employee = report;
    fixture.detectChanges();

    late.next([{ id: 9, employeeId: 1, title: 'Passport', fileName: 'p.pdf', category: 'Identity', mimeType: 'application/pdf', size: 1, uploadedAt: '2026-01-01', uploadedBy: 'x' }]);
    fixture.detectChanges();

    expect(el().querySelector('[aria-labelledby="documents-title"]')).toBeNull();
  });

  it('should show documents to HR and the person, but not to a lead', () => {
    const card = () => el().querySelector('[aria-labelledby="documents-title"]');
    expect(Array.from(card()!.querySelectorAll('.plain-list li span')).map((s) => s.textContent!.trim())).toEqual(['Passport', 'Identity, expired']);
    expect(card()!.querySelector('a[href="/documents?employeeId=1"]')).not.toBeNull();
    render('Team Lead', 5);
    expect(card()).toBeNull();
    render('Employee', 1);
    expect(card()!.querySelector('a[href="/documents"]')).not.toBeNull();
  });
});
