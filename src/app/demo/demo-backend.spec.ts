import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpInterceptorFn, HttpRequest, HttpResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { DemoBackend, demoBackendInterceptor } from './demo-backend';
import { demoNotificationBacklog } from './demo-notifications';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, ROLE_PERMISSIONS, createDemoDatabase, daysFromToday, workEmail } from './demo-data';
import { CONTRACT_OFFBOARDING_TEMPLATE } from '../shared/functions/journeys';
import { CONTRACTOR_IDS } from './demo-hiring';
import { ALL_PERMISSION_NAMES } from '../infrastructure/types/permissions';
import { Employee } from '../infrastructure/types/employee';
import { Project } from '../infrastructure/types/project';
import { Candidate } from '../infrastructure/types/candidate';
import { TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { Course, Enrollment } from '../infrastructure/types/course';
import { LeaveBalance, nextWorkingDay } from '../shared/functions/leave';
import { PayBand, SalaryChange, SharePrice, StockGrant } from '../infrastructure/types/compensation';
import { currencyFor, currentSalary } from '../shared/functions/pay';
import { sharePriceOn, vestedShares } from '../shared/functions/equity';
import { Goal, Review, ReviewCycle } from '../infrastructure/types/performance';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { AuditPage } from '../infrastructure/types/audit';
import { DocumentRecord } from '../infrastructure/types/document';
import { makePdf, toDataUrl } from '../shared/functions/documents';
import { Survey, SurveyResults } from '../infrastructure/types/survey';
import { BenefitElection, BenefitPlan, EnrollmentWindow, SpecialEnrollment } from '../infrastructure/types/benefits';

describe('DemoBackend', () => {
  let http: HttpClient;
  let backend: DemoBackend;
  const seed = createDemoDatabase();
  /** Contract staff have no salary, reviews, benefits or leave allowance (see demo-hiring.spec.ts). */
  const permanentStaff = seed.employees.filter((e) => !CONTRACTOR_IDS.includes(e.id));

  /** The session the next request carries, like the app's auth interceptor. */
  let token: string | null = null;
  const withToken: HttpInterceptorFn = (req, next) =>
    next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);

  type Session = { token: string; user: { name: string; role: string; employeeId?: number }; permissions: Record<string, boolean> };
  const signIn = async (email: string, password = DEMO_PASSWORD) => {
    token = null;
    const session = await firstValueFrom(http.post<Session>('/api/auth/login', { email, password }));
    token = session.token;
    return session;
  };

  const request = <T>(observable: Observable<T>) => firstValueFrom(observable);
  const expectError = async (promise: Promise<unknown>, status: number) => {
    try {
      await promise;
      fail(`expected HTTP ${status}`);
    } catch (error) {
      expect((error as HttpErrorResponse).status).toBe(status);
    }
  };

  beforeEach(async () => {
    localStorage.clear();
    token = null;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([withToken, demoBackendInterceptor]))],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(DemoBackend);
    backend.latency = 0;
    // Most tests work as HR, who may do everything.
    await signIn('admin@acme.com');
  });

  afterEach(() => localStorage.clear());

  it('should list a collection', async () => {
    const employees = await request(http.get<Employee[]>('/employees'));
    expect(employees.length).toBe(seed.employees.length);
  });

  it('should ignore the API host prefix', async () => {
    const employee = await request(http.get<Employee>('http://localhost:3000/employees/1'));
    expect(employee.firstName).toBe(seed.employees[0].firstName);
  });

  it('should filter with _like as a case-insensitive substring', async () => {
    const candidates = await request(http.get<Candidate[]>('/candidates?firstName_like=zO'));
    expect(candidates.map(c => c.firstName)).toEqual(['Zoe']);
  });

  it('should filter with _like as an array member', async () => {
    const projects = await request(http.get<Project[]>('/projects?employees_like=2'));
    expect(projects.every(p => p.employees.includes(2))).toBeTrue();
    expect(projects.length).toBe(seed.projects.filter(p => p.employees.includes(2)).length);
  });

  it('should return 404 for a missing record', async () => {
    await expectError(request(http.get('/employees/999')), 404);
  });

  it('should create, update and delete records', async () => {
    const created = await request(http.post<Employee>('/employees', {
      firstName: 'Test', lastName: 'User', email: 't@u.demo', position: 'QA', level: 'Junior',
    }));
    expect(created.id).toBe(seed.employees.length + 1);
    expect(created.isAvailable).toBeTrue();

    const updated = await request(http.patch<Employee>(`/employees/${created.id}`, { level: 'Middle' }));
    expect(updated.level).toBe('Middle');
    expect(updated.firstName).toBe('Test');

    await request(http.delete(`/employees/${created.id}`));
    await expectError(request(http.get(`/employees/${created.id}`)), 404);
  });

  it('should remove time off and project membership when an employee is deleted', async () => {
    await request(http.delete('/employees/2'));

    const requests = await request(http.get<TimeOffRequest[]>('/time-off-requests'));
    const projects = await request(http.get<Project[]>('/projects'));
    expect(requests.some(r => r.employeeId === 2)).toBeFalse();
    expect(projects.some(p => p.employees.includes(2))).toBeFalse();
  });

  it('should derive availability from approved time off covering today', async () => {
    // A week around today always holds a working day, and this type has no balance to run out.
    const created = await request(http.post<TimeOffRequest>('/time-off-requests', {
      employeeId: 1, startDate: daysFromToday(-3), endDate: daysFromToday(3), type: 'Maternity Leave',
    }));
    expect(created.status).toBe('Pending');
    expect((await request(http.get<Employee>('/employees/1'))).isAvailable).toBeTrue();

    await request(http.patch(`/time-off-requests/${created.id}`, { status: 'Approved' }));
    expect((await request(http.get<Employee>('/employees/1'))).isAvailable).toBeFalse();
  });

  it('should log in a demo account and return its permissions', async () => {
    const response = await request(http.post<{ token: string; user: { role: string }; permissions: object }>(
      '/api/auth/login', { email: 'ADMIN@acme.com', password: DEMO_PASSWORD },
    ));
    expect(response.token).toBeTruthy();
    expect(response.user.role).toBe('HR Administrator');
    expect(response.permissions).toEqual(jasmine.objectContaining({ DeleteEmployee: true }));
    expect('password' in response.user).toBeFalse();
  });

  it('should reject a wrong password', async () => {
    await expectError(request(http.post('/api/auth/login', { email: 'admin@acme.com', password: 'nope' })), 401);
  });

  it('should register a new account that can then log in', async () => {
    await request(http.post('/api/auth/register', { email: 'new@acme.com', password: 'long enough' }));
    await expectError(request(http.post('/api/auth/register', { email: 'new@acme.com', password: 'long enough' })), 409);

    const response = await request(http.post<{ token: string }>('/api/auth/login', { email: 'new@acme.com', password: 'long enough' }));
    expect(response.token).toBeTruthy();
  });

  it('should store a registered password only as a salted hash', async () => {
    await request(http.post('/api/auth/register', { email: 'new@acme.com', password: 'long enough' }));
    const saved = localStorage.getItem('acme-people-db')!;
    expect(saved).not.toContain('long enough');
    const [user] = JSON.parse(saved).users as { password?: string; passwordHash?: string }[];
    expect(user.password).toBeUndefined();
    expect(user.passwordHash).toMatch(/^pbkdf2-sha256\$/);
  });

  it('should refuse registrations with a bad address or a short password', async () => {
    await expectError(request(http.post('/api/auth/register', { email: 'not-an-address', password: 'long enough' })), 422);
    await expectError(request(http.post('/api/auth/register', { email: 'new@acme.com', password: 'short' })), 422);
    await expectError(request(http.post('/api/auth/register', { email: 'new@acme.com', password: 12345678 })), 400);
  });

  describe('performance', () => {
    it('should not rewrite the stored data for a read', async () => {
      const setItem = spyOn(Storage.prototype, 'setItem').and.callThrough();
      await request(http.get('/employees'));
      await request(http.get('/salary-changes'));
      expect(setItem.calls.allArgs().some(([key]) => key === 'acme-people-db')).toBeFalse();

      // A read that writes the audit log is saved, as is any change.
      const personal = seed.documents.find((d) => d.employeeId !== undefined)!;
      await request(http.get(`/documents/${personal.id}/content`));
      expect(setItem.calls.allArgs().some(([key]) => key === 'acme-people-db')).toBeTrue();
    });

    it('should list a large reporting line quickly', async () => {
      // Olivia (1) heads a long chain of 3,000 extra people, each with a salary.
      // Seeded in memory, so the fixture never goes near storage.
      const db = backend['db'];
      const first = 1000;
      for (let i = 0; i < 3000; i++) {
        const id = first + i;
        db.employees.push({ ...seed.employees[1], id, managerId: i === 0 ? 1 : id - 1 });
        db['salary-changes'].push({ ...seed['salary-changes'][0], id: 10_000 + i, employeeId: id });
      }
      await signIn('lead@acme.com');

      const started = performance.now();
      const changes = await request(http.get<SalaryChange[]>('/salary-changes'));
      const employees = await request(http.get<Employee[]>('/employees'));
      expect(changes.filter((c) => c.employeeId >= first).length).toBe(3000);
      expect(employees.length).toBe(db.employees.length);
      expect(performance.now() - started).toBeLessThan(1000);
    });
  });

  describe('with a second tab open', () => {
    /** Another copy of the app, reading and writing the same storage. */
    let other: DemoBackend;
    const inOther = (method: 'GET' | 'PATCH' | 'DELETE', url: string, body: unknown = null) => {
      const req = new HttpRequest<unknown>(method as 'PATCH', url, body, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) });
      return firstValueFrom(other.handle(req)!) as Promise<HttpResponse<Employee>>;
    };
    beforeEach(() => {
      other = TestBed.runInInjectionContext(() => new DemoBackend());
      other.latency = 0;
    });

    it("should keep both tabs' changes and both audit entries", async () => {
      await request(http.patch('/employees/2', { location: 'Lisbon' }));
      await inOther('PATCH', '/employees/3', { location: 'Berlin' });
      await request(http.patch('/employees/4', { location: 'Remote' }));

      const saved = JSON.parse(localStorage.getItem('acme-people-db')!) as typeof seed;
      expect([2, 3, 4].map(id => saved.employees.find(e => e.id === id)!.location)).toEqual(['Lisbon', 'Berlin', 'Remote']);
      expect(saved['audit-log'].slice(-3).map(e => e.entityId)).toEqual([2, 3, 4]);
    });

    it('should show what the other tab changed, removed or reset', async () => {
      await request(http.patch('/employees/2', { location: 'Lisbon' }));
      expect((await inOther('GET', '/employees/2')).body!.location).toBe('Lisbon');
      await inOther('DELETE', '/employees/18');
      await expectError(request(http.get('/employees/18')), 404);
      other.reset();
      expect((await request(http.get<Employee>('/employees/2'))).location).toBe(seed.employees[1].location);
    });

    it('should never give two people the same id', async () => {
      const hire = { firstName: 'New', lastName: 'Hire', email: 'new.hire@acme.com', position: 'QA', level: 'Junior' };
      const { id } = await request(http.post<Employee>('/employees', hire));
      const req = new HttpRequest<unknown>('POST', '/employees', { ...hire, email: 'newer.hire@acme.com' }, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) });
      const second = await firstValueFrom(other.handle(req)!) as HttpResponse<Employee>;
      expect(second.body!.id).toBe(id + 1);
    });
  });

  it('should save only when something changed', async () => {
    const save = spyOn(Storage.prototype, 'setItem').and.callThrough();
    await request(http.get('/employees'));
    await expectError(request(http.patch('/employees/2', { level: 'Emperor' })), 422);
    await expectError(request(http.delete('/employees/999')), 404);
    expect(save).not.toHaveBeenCalled();
    await request(http.patch('/employees/2', { level: 'Lead' }));
    expect(save).toHaveBeenCalled();
  });

  it('should persist changes and restore the seed on reset', async () => {
    await request(http.delete('/employees/1'));
    expect(JSON.parse(localStorage.getItem('acme-people-db')!).employees.length).toBe(seed.employees.length - 1);

    backend.reset();
    const employees = await request(http.get<Employee[]>('/employees'));
    expect(employees.length).toBe(seed.employees.length);
  });

  it('should pass through requests it does not own', () => {
    expect(backend.handle({ urlWithParams: '/assets/x.json', url: '/assets/x.json', method: 'GET' } as any)).toBeNull();
  });

  it('should build plain ASCII work emails from names', () => {
    expect(workEmail('James', "O'Connor")).toBe('james.oconnor@acme.com');
    expect(workEmail('Amelia', 'García')).toBe('amelia.garcia@acme.com');
  });

  describe('learning', () => {
    it('should derive enrollment status and progress from completed modules', async () => {
      const course = await request(http.get<Course>('/courses/5'));
      const created = await request(http.post<Enrollment>('/enrollments', { courseId: 5, employeeId: 18 }));
      expect(created.status).toBe('Not started');
      expect(created.progress).toBe(0);

      const started = await request(http.patch<Enrollment>(`/enrollments/${created.id}`, { completedModules: 2 }));
      expect(started.status).toBe('In progress');
      expect(started.progress).toBe(Math.round((2 / course.modules.length) * 100));
      expect(started.completedAt).toBeUndefined();

      const done = await request(http.patch<Enrollment>(`/enrollments/${created.id}`, { completedModules: 99 }));
      expect(done.completedModules).toBe(course.modules.length);
      expect(done.status).toBe('Completed');
      expect(done.progress).toBe(100);
      expect(done.completedAt).toBe(daysFromToday(0));

      const reopened = await request(http.patch<Enrollment>(`/enrollments/${created.id}`, { completedModules: 1 }));
      expect(reopened.completedAt).toBeUndefined();
    });

    it('should not store the derived fields', async () => {
      const created = await request(http.post<Enrollment>('/enrollments', { courseId: 5, employeeId: 18, status: 'Completed' }));
      const stored = JSON.parse(localStorage.getItem('acme-people-db')!).enrollments.find((e: Enrollment) => e.id === created.id);
      expect(stored.status).toBeUndefined();
      expect(created.status).toBe('Not started');
    });

    it('should filter enrollments by employee and course', async () => {
      const forEmployee = await request(http.get<Enrollment[]>('/enrollments?employeeId=2'));
      expect(forEmployee.length).toBeGreaterThan(0);
      expect(forEmployee.every(e => e.employeeId === 2)).toBeTrue();

      const forCourse = await request(http.get<Enrollment[]>('/enrollments?courseId=1'));
      expect(forCourse.length).toBe(seed.employees.length);
    });

    it("should show each person's training only to them and whoever assigns it", async () => {
      const whose = async () => new Set((await request(http.get<Enrollment[]>('/enrollments'))).map(e => e.employeeId));
      expect((await whose()).size).toBe(seed.employees.length);
      const someoneElses = seed.enrollments.find(e => e.employeeId === 3)!;

      await signIn('employee@acme.com');
      expect([...await whose()]).toEqual([15]);
      expect(await request(http.get<Enrollment[]>('/enrollments?employeeId=3'))).toEqual([]);
      await expectError(request(http.get(`/enrollments/${someoneElses.id}`)), 404);

      await signIn('lead@acme.com');
      const team = await whose();
      expect(team.has(2)).toBeTrue();
      expect(team.has(3)).toBeFalse();

      await signIn('recruiter@acme.com');
      expect((await whose()).size).toBe(0);
    });

    it("should give everyone a course's totals, worked out and never stored", async () => {
      const id = seed.courses[0].id;
      const everyone = await request(http.get<Enrollment[]>(`/enrollments?courseId=${id}`));
      await request(http.patch(`/courses/${id}`, { enrolledCount: 999 }));
      await signIn('employee@acme.com');
      const course = await request(http.get<Course>(`/courses/${id}`));
      expect(course.enrolledCount).toBe(everyone.length);
      expect(course.completedCount).toBe(everyone.filter(e => e.status === 'Completed').length);
      expect(Object.keys(backend['db'].courses[0])).not.toContain('enrolledCount');
    });

    it('should reject a duplicate enrollment and an unknown course', async () => {
      await expectError(request(http.post('/enrollments', { courseId: 1, employeeId: 1 })), 409);
      await expectError(request(http.post('/enrollments', { courseId: 999, employeeId: 1 })), 400);
    });

    it('should enroll a new employee in every mandatory course', async () => {
      const created = await request(http.post<Employee>('/employees', {
        firstName: 'New', lastName: 'Hire', email: 'n@h.demo', position: 'QA', level: 'Junior',
      }));
      const enrollments = await request(http.get<Enrollment[]>(`/enrollments?employeeId=${created.id}`));

      const mandatory = seed.courses.filter(c => c.mandatory).map(c => c.id);
      expect(enrollments.map(e => e.courseId).sort()).toEqual(mandatory.sort());
      expect(enrollments.every(e => e.dueDate === daysFromToday(30))).toBeTrue();
    });

    it('should remove enrollments with their employee or course', async () => {
      await request(http.delete('/employees/2'));
      await request(http.delete('/courses/1'));

      const enrollments = await request(http.get<Enrollment[]>('/enrollments'));
      expect(enrollments.some(e => e.employeeId === 2 || e.courseId === 1)).toBeFalse();
    });

    it('should add learning data to demo data saved before it existed', () => {
      const old = createDemoDatabase() as Partial<typeof seed>;
      old.employees = old.employees!.filter(e => e.id !== 3);
      delete old.courses;
      delete old.enrollments;
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = JSON.parse(JSON.stringify((migrated as unknown as { db: typeof seed }).db)) as typeof seed;
      expect(db.employees.length).toBe(seed.employees.length - 1);
      expect(db.courses.length).toBe(seed.courses.length);
      expect(db.enrollments.some(e => e.employeeId === 3)).toBeFalse();
      expect(db.enrollments.length).toBeGreaterThan(0);
    });
  });

  describe('demo accounts', () => {
    it('should sign every built-in account in with the shared password and its role\'s permissions', async () => {
      for (const account of DEMO_ACCOUNTS) {
        const session = await signIn(account.email);
        expect(session.user.role).withContext(account.email).toBe(account.role);
        // Every permission is spelled out, so nothing is inherited from a previous sign-in.
        expect(Object.keys(session.permissions).sort()).toEqual([...ALL_PERMISSION_NAMES].sort());
        const granted = ALL_PERMISSION_NAMES.filter((name) => session.permissions[name]);
        expect(granted.sort()).withContext(account.email).toEqual([...ROLE_PERMISSIONS[account.role]].sort());
      }
    });

    it('should link the team lead and the employee to their People records', async () => {
      const employees = await request(http.get<Employee[]>('/employees'));
      for (const account of DEMO_ACCOUNTS.filter((a) => a.employeeId)) {
        const person = employees.find((e) => e.id === account.employeeId)!;
        expect(`${person.firstName} ${person.lastName}`).withContext(account.email).toBe(account.name);
      }
    });

    it('should point old @hrms.demo addresses at the matching @acme.com account', async () => {
      token = null;
      try {
        await request(http.post('/api/auth/login', { email: 'lead@hrms.demo', password: DEMO_PASSWORD }));
        fail('expected 401');
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        expect(status).toBe(401);
        expect(body.message).toContain('lead@acme.com');
        expect(body.message).toContain(DEMO_PASSWORD);
      }
    });

    it('should keep working when saved data holds stale copies of the built-in accounts', async () => {
      const stale = createDemoDatabase() as unknown as { users: object[] };
      stale.users = [
        { name: 'Alex Morgan', email: 'admin@acme.com', role: 'HR Administrator', password: 'old', permissions: {} },
        { name: 'Sam Rivera', email: 'lead@hrms.demo', role: 'Team Lead', password: 'demo', permissions: {} },
        { name: 'me', email: 'me@example.com', role: 'HR Administrator', password: 'pw', permissions: {} },
      ];
      localStorage.setItem('acme-people-db', JSON.stringify(stale));
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideHttpClient(withInterceptors([withToken, demoBackendInterceptor]))],
      });
      http = TestBed.inject(HttpClient);
      TestBed.inject(DemoBackend).latency = 0;

      const admin = await signIn('admin@acme.com');
      expect(admin.permissions['DeleteEmployee']).toBeTrue();
      const registered = await signIn('me@example.com', 'pw');
      expect(registered.user.role).toBe('HR Administrator');

      const saved = JSON.parse(localStorage.getItem('acme-people-db')!).users as { email: string; permissions?: object; password?: string; passwordHash?: string }[];
      expect(saved.map((u) => u.email)).toEqual(['me@example.com']);
      expect(saved[0].permissions).toBeUndefined();
      // A password saved as typed by an older version is hashed on the way in.
      expect(saved[0].password).toBeUndefined();
      expect(saved[0].passwordHash).toMatch(/^pbkdf2-sha256\$/);
    });

    it('should not let anyone register a built-in address', async () => {
      await expectError(request(http.post('/api/auth/register', { email: 'Employee@acme.com', password: 'long enough' })), 409);
    });

    it('should describe the session behind a token', async () => {
      await signIn('employee@acme.com');
      const session = await request(http.get<Session>('/api/auth/session'));
      expect(session.user).toEqual(jasmine.objectContaining({ name: 'Charlotte Dubois', role: 'Employee', employeeId: 15 }));
      expect(session.permissions['ApproveTimeOff']).toBeFalse();
    });

    it('should refuse sessions it did not issue', async () => {
      token = 'demo-1f0c-old-style';
      await expectError(request(http.get('/api/auth/session')), 401);
      token = `demo.${btoa('nobody@acme.com')}.abc`;
      await expectError(request(http.get('/api/auth/session')), 401);
      token = null;
      await expectError(request(http.get('/api/auth/session')), 401);
    });

    it('should refuse a token made up for another account', async () => {
      // Tokens used to carry the account's address, so anyone could write one.
      token = `demo.${btoa(encodeURIComponent('admin@acme.com'))}.0123456789`;
      await expectError(request(http.get('/employees')), 401);
      token = `demo.${'0'.repeat(64)}`;
      await expectError(request(http.get('/employees')), 401);
    });

    it('should not put the account or a usable token in the session it hands out', async () => {
      const { token: issued } = await signIn('admin@acme.com');
      expect(issued).not.toContain(btoa(encodeURIComponent('admin@acme.com')));
      expect(localStorage.getItem('acme-people-sessions')).not.toContain(issued);
    });

    it('should end the session on sign-out', async () => {
      const { token: issued } = await signIn('employee@acme.com');
      await request(http.post('/api/auth/logout', {}));
      token = issued;
      await expectError(request(http.get('/api/auth/session')), 401);
      await expectError(request(http.get('/employees')), 401);
    });

    it('should end a session once it expires', async () => {
      await signIn('employee@acme.com');
      const later = Date.now() + 13 * 60 * 60 * 1000;
      spyOn(Date, 'now').and.returnValue(later);
      await expectError(request(http.get('/api/auth/session')), 401);
    });

    it('should lock an address for a while after repeated wrong passwords', async () => {
      token = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        await expectError(request(http.post('/api/auth/login', { email: 'lead@acme.com', password: 'guess' })), 401);
      }
      await expectError(request(http.post('/api/auth/login', { email: 'lead@acme.com', password: DEMO_PASSWORD })), 429);
      // Other addresses are unaffected.
      await signIn('employee@acme.com');
    });

    describe('after repeated wrong passwords', () => {
      const guess = (email: string) => expectError(request(http.post('/api/auth/login', { email, password: 'guess' })), 401);
      const entries = () => backend['db']['audit-log'];
      let now: number;
      beforeEach(async () => {
        token = null;
        now = Date.now();
        spyOn(Date, 'now').and.callFake(() => now);
        for (let attempt = 0; attempt < 5; attempt++) await guess('lead@acme.com');
      });

      it('should keep the address locked after a reload, for five minutes', async () => {
        backend = TestBed.runInInjectionContext(() => new DemoBackend());
        const login = () => backend['auth']('login', new HttpRequest('POST', '/api/auth/login', { email: 'lead@acme.com', password: DEMO_PASSWORD })).status;
        expect(login()).toBe(429);
        now += 5 * 60 * 1000 - 1;
        expect(login()).toBe(429);
        now += 1;
        expect(login()).toBe(200);
      });

      it('should still lock when storage is blocked', async () => {
        spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
        spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
        for (let attempt = 0; attempt < 5; attempt++) await guess('recruiter@acme.com');
        await expectError(request(http.post('/api/auth/login', { email: 'recruiter@acme.com', password: DEMO_PASSWORD })), 429);
      });

      it('should stay locked however many other addresses are tried', async () => {
        for (let i = 0; i < 250; i++) await guess(`someone${i}@acme.com`);
        await expectError(request(http.post('/api/auth/login', { email: 'lead@acme.com', password: DEMO_PASSWORD })), 429);
      });

      it('should still sign people in when the saved list is unreadable', async () => {
        for (const saved of ['null', '[1]', '{"a":null}', 'oops']) {
          localStorage.setItem('acme-people-failed-sign-ins', saved);
          await signIn('admin@acme.com');
        }
      });

      it('should not store who tried', () => {
        expect(localStorage.getItem('acme-people-failed-sign-ins')).toBeTruthy();
        expect(localStorage.getItem('acme-people-failed-sign-ins')).not.toContain('lead@');
      });

      it('should log the lock once, and not the tries after it', async () => {
        const before = entries().length;
        expect(entries().at(-1)!.summary).toBe('Failed sign-in for lead@acme.com. Locked for five minutes');
        await expectError(request(http.post('/api/auth/login', { email: 'lead@acme.com', password: 'guess' })), 429);
        expect(entries().length).toBe(before);
      });
    });

    it('should let only HR change projects', async () => {
      const project = seed.projects[0];
      for (const email of ['employee@acme.com', 'lead@acme.com', 'recruiter@acme.com', 'learning@acme.com']) {
        await signIn(email);
        expect((await request(http.get<Project[]>('/projects'))).length).withContext(email).toBe(seed.projects.length);
        await expectError(request(http.post('/projects', { name: 'Shadow project', employees: [] })), 403);
        await expectError(request(http.patch(`/projects/${project.id}`, { employees: [] })), 403);
        await expectError(request(http.delete(`/projects/${project.id}`)), 403);
      }
      await signIn('admin@acme.com');
      const renamed = await request(http.patch<Project>(`/projects/${project.id}`, { name: 'Renamed' }));
      expect(renamed.name).toBe('Renamed');
    });

    it('should refuse data requests without a session', async () => {
      token = null;
      await expectError(request(http.get('/employees')), 401);
    });
  });

  describe('permissions', () => {
    const refusal = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    /** A month out, moved off any weekend or public holiday so it costs exactly one day of leave. */
    const aWorkingDay = nextWorkingDay(daysFromToday(30), 'London');
    const OUTSIDE_TEAM = '403 You can only do this for people who report to you.';

    describe('time off privacy', () => {
      const requests = () => request(http.get<TimeOffRequest[]>('/time-off-requests'));
      const byId = (rows: TimeOffRequest[], id: number) => rows.find((r) => r.id === id);

      it('should send why someone is away only to them and whoever approves their leave', async () => {
        const DECIDES: Record<string, number[] | 'everyone'> = {
          'admin@acme.com': 'everyone',
          // Olivia (1) and everyone below her. Sophia (7) and her team aren't.
          'lead@acme.com': [1, 2, 4, 6, 8, 11, 12, 15, 16, 17, 18],
          'recruiter@acme.com': [],
          'learning@acme.com': [],
          'employee@acme.com': [15],
        };
        expect(Object.keys(DECIDES).sort()).toEqual(DEMO_ACCOUNTS.map((a) => a.email).sort());
        for (const [email, people] of Object.entries(DECIDES)) {
          await signIn(email);
          const rows = await requests();
          expect(rows.length).toBeGreaterThan(5);
          for (const row of rows) {
            const told = people === 'everyone' || people.includes(row.employeeId);
            expect('type' in row).withContext(`${email} on request ${row.id}, in the list`).toBe(told);
            const single = await request(http.get<TimeOffRequest>(`/time-off-requests/${row.id}`));
            expect('type' in single).withContext(`${email} on request ${row.id}, on its own`).toBe(told);
          }
        }
      });

      it('should still say who is away and until when, for planning', async () => {
        await signIn('employee@acme.com');
        const sick = seed['time-off-requests'].find((r) => r.id === 2)!;
        expect(byId(await requests(), 2)).toEqual({
          id: 2, employeeId: 9, startDate: sick.startDate, endDate: sick.endDate, status: 'Approved',
        });
      });

      it('should not name a kind of leave in the notifications every account gets', () => {
        const text = demoNotificationBacklog().map((n) => n.message).join(' ');
        expect(text).toContain('requested 5 days off');
        expect(text).not.toMatch(/vacation|sick|maternity|paternity/i);
      });

      it("should keep other people's comments and declined requests from an employee", async () => {
        await signIn('employee@acme.com');
        const rows = await requests();
        // Charlotte's own request, comment and all.
        expect(byId(rows, 13)?.comment).toBe("Cousin's wedding in Lyon");
        // Everyone else's: who is away and when, never why.
        expect(byId(rows, 2)).toEqual(jasmine.objectContaining({ employeeId: 9, status: 'Approved' }));
        expect(rows.filter((r) => r.employeeId !== 15).some((r) => 'comment' in r)).toBeFalse();
        expect(byId(rows, 8)).toBeUndefined();
        await expectError(request(http.get('/time-off-requests/8')), 404);
      });

      it('should show a lead the comments of the people they approve for, and only theirs', async () => {
        await signIn('lead@acme.com');
        const rows = await requests();
        expect(byId(rows, 4)?.comment).toBe('Hiking week');
        expect(byId(rows, 8)?.comment).toBe('Conference — overlaps release');
        expect(byId(rows, 7)).toBeDefined();
        expect('comment' in byId(rows, 7)!).toBeFalse();
      });

      it('should show HR everything', async () => {
        const rows = await requests();
        expect(rows.length).toBe(seed['time-off-requests'].length);
        expect(byId(rows, 7)?.comment).toBe('Wedding and honeymoon');
      });
    });

    describe('a team lead, who acts only for their own reporting line', () => {
      // Olivia (1) leads Liam (2) directly and Henry (18) through Evelyn (17).
      // Ava (3) and Harper (13) report to Sophia.
      beforeEach(() => signIn('lead@acme.com'));

      it('should edit direct and indirect reports, but nobody else and not themselves', async () => {
        expect(await refusal(request(http.patch('/employees/2', { level: 'Lead' })))).toBe('allowed');
        expect(await refusal(request(http.patch('/employees/18', { level: 'Senior' })))).toBe('allowed');
        expect(await refusal(request(http.patch('/employees/3', { level: 'Lead' })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.patch('/employees/1', { level: 'Senior' })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.put('/employees/3', { ...seed.employees[2], level: 'Lead' })))).toBe(OUTSIDE_TEAM);
      });

      it("should decide their reports' time off, but not another team's", async () => {
        // Request 4 is Liam's; 6 is Harper's.
        expect(await refusal(request(http.patch('/time-off-requests/4', { status: 'Approved' })))).toBe('allowed');
        expect(await refusal(request(http.patch('/time-off-requests/6', { status: 'Approved' })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.patch('/time-off-requests/6', { status: 'Rejected' })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.delete('/time-off-requests/6')))).toBe(OUTSIDE_TEAM);
      });

      it('should book for a report, but not for someone on another team', async () => {
        const booking = { startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation' };
        expect(await refusal(request(http.post('/time-off-requests', { ...booking, employeeId: 18 })))).toBe('allowed');
        expect(await refusal(request(http.post('/time-off-requests', { ...booking, employeeId: 3 })))).toBe(OUTSIDE_TEAM);
      });

      it('should book their own time off but leave the decision to someone else', async () => {
        const own = await request(http.post<TimeOffRequest>('/time-off-requests', {
          employeeId: 1, startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation',
        }));
        expect(await refusal(request(http.patch(`/time-off-requests/${own.id}`, { status: 'Approved' })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.delete(`/time-off-requests/${own.id}`)))).toBe('allowed');
      });

      it("should not move a report's request onto someone outside the team", async () => {
        expect(await refusal(request(http.patch('/time-off-requests/4', { employeeId: 3 })))).toBe(OUTSIDE_TEAM);
      });

      it('should assign and unassign training within the team only', async () => {
        const assigned = await request(http.post<Enrollment>('/enrollments', { courseId: 4, employeeId: 18 }));
        expect(await refusal(request(http.delete(`/enrollments/${assigned.id}`)))).toBe('allowed');
        expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 3 })))).toBe(OUTSIDE_TEAM);

        // From the data itself: the API doesn't show a lead another team's training.
        const other = backend['db'].enrollments.find((e) => e.employeeId === 3)!;
        expect(await refusal(request(http.patch(`/enrollments/${other.id}`, { dueDate: daysFromToday(90) })))).toBe(OUTSIDE_TEAM);
        expect(await refusal(request(http.delete(`/enrollments/${other.id}`)))).toBe(OUTSIDE_TEAM);
      });
    });

    it('should let HR and the learning coordinator act for anyone', async () => {
      // HR decides the request of a lead, who can't decide their own.
      expect(await refusal(request(http.patch('/time-off-requests/6', { status: 'Approved' })))).toBe('allowed');
      expect(await refusal(request(http.patch('/employees/3', { level: 'Lead' })))).toBe('allowed');

      await signIn('learning@acme.com');
      expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 3 })))).toBe('allowed');
      expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 18 })))).toBe('allowed');
    });

    it('should let an employee read People but change nothing about other people', async () => {
      await signIn('employee@acme.com');
      expect((await request(http.get<Employee[]>('/employees'))).length).toBe(seed.employees.length);
      expect(await refusal(request(http.post('/employees', { firstName: 'X' })))).toBe("403 Your role can't add people.");
      expect(await refusal(request(http.patch('/employees/2', { level: 'Lead' })))).toBe("403 Your role can't edit people.");
      expect(await refusal(request(http.get('/candidates')))).toBe("403 Your role can't work on hiring.");
      expect(await refusal(request(http.post('/courses', { title: 'X' })))).toBe("403 Your role can't change the course catalog.");
    });

    it('should let an employee book and withdraw only their own time off', async () => {
      await signIn('employee@acme.com');
      const own = await request(http.post<TimeOffRequest>('/time-off-requests', {
        employeeId: 15, startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation',
      }));
      expect(own.status).toBe('Pending');
      expect(await refusal(request(http.post('/time-off-requests', {
        employeeId: 2, startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation',
      })))).toBe("403 Your role can't approve time off.");
      expect(await refusal(request(http.patch(`/time-off-requests/${own.id}`, { status: 'Approved' })))).toContain('403');
      // Someone else's request (Liam's, id 4) stays out of reach.
      expect(await refusal(request(http.delete('/time-off-requests/4')))).toContain('403');
      expect(await refusal(request(http.delete(`/time-off-requests/${own.id}`)))).toBe('allowed');
    });

    it('should not let anyone book time off that is already approved', async () => {
      await signIn('employee@acme.com');
      const own = await request(http.post<TimeOffRequest>('/time-off-requests', {
        employeeId: 15, startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation', status: 'Approved',
      }));
      expect(own.status).toBe('Pending');
    });

    it('should not let an employee withdraw a request once it is decided', async () => {
      const own = await request(http.post<TimeOffRequest>('/time-off-requests', {
        employeeId: 15, startDate: aWorkingDay, endDate: aWorkingDay, type: 'Vacation',
      }));
      await request(http.patch(`/time-off-requests/${own.id}`, { status: 'Approved' }));

      await signIn('employee@acme.com');
      expect(await refusal(request(http.delete(`/time-off-requests/${own.id}`)))).toContain('403');
    });

    it('should let an employee record progress on their own training only', async () => {
      await signIn('employee@acme.com');
      const enrollments = await request(http.get<Enrollment[]>('/enrollments'));
      const own = enrollments.find((e) => e.employeeId === 15 && e.status !== 'Completed')!;
      const other = backend['db'].enrollments.find((e) => e.employeeId !== 15)!;

      const updated = await request(http.patch<Enrollment>(`/enrollments/${own.id}`, { completedModules: own.completedModules + 1 }));
      expect(updated.completedModules).toBe(own.completedModules + 1);
      expect(await refusal(request(http.patch(`/enrollments/${other.id}`, { completedModules: 1 })))).toBe("403 Your role can't assign training.");
      expect(await refusal(request(http.patch(`/enrollments/${own.id}`, { dueDate: daysFromToday(90) })))).toContain('403');
      expect(await refusal(request(http.delete(`/enrollments/${own.id}`)))).toContain('403');
      expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 15 })))).toContain('403');
    });

    it('should let a team lead edit roles but not private details, and not remove people', async () => {
      await signIn('lead@acme.com');
      expect(await refusal(request(http.patch('/employees/2', { level: 'Lead', location: 'Berlin' })))).toBe('allowed');
      expect(await refusal(request(http.patch('/employees/2', { phone: '+44 20 7946 0999' })))).toBe("403 Your role can't change private details.");
      // Sending a private field unchanged is not a change.
      const liam = await request(http.get<Employee>('/employees/2'));
      expect(await refusal(request(http.patch('/employees/2', { firstName: liam.firstName, level: 'Senior' })))).toBe('allowed');
      expect(await refusal(request(http.delete('/employees/2')))).toBe("403 Your role can't remove people.");
      expect(await refusal(request(http.post('/employees', { firstName: 'X' })))).toContain('403');
    });

    it('should let a team lead approve time off, hire and assign training, but not change the catalog', async () => {
      await signIn('lead@acme.com');
      expect(await refusal(request(http.patch('/time-off-requests/4', { status: 'Approved' })))).toBe('allowed');
      expect(await refusal(request(http.get('/candidates')))).toBe('allowed');
      expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 2 })))).toBe('allowed');
      expect(await refusal(request(http.patch('/courses/1', { title: 'X' })))).toContain('403');
    });

    it('should let a recruiter hire and add people, and nothing else', async () => {
      await signIn('recruiter@acme.com');
      expect(await refusal(request(http.patch('/candidates/1', { status: 'Interview preparation' })))).toBe('allowed');
      expect(await refusal(request(http.post('/employees', {
        firstName: 'New', lastName: 'Hire', email: 'n@h.acme', position: 'QA', level: 'Junior',
      })))).toBe('allowed');
      expect(await refusal(request(http.patch('/employees/2', { level: 'Lead' })))).toContain('403');
      expect(await refusal(request(http.patch('/time-off-requests/4', { status: 'Approved' })))).toContain('403');
      expect(await refusal(request(http.post('/enrollments', { courseId: 4, employeeId: 2 })))).toContain('403');
    });

    it('should let a learning coordinator run the catalog and assign training, and nothing else', async () => {
      await signIn('learning@acme.com');
      const course = await request(http.post<Course>('/courses', {
        title: 'Fire Safety', category: 'Compliance', format: 'Video', durationHours: 1, description: 'x', modules: ['a'],
      }));
      expect(course.id).toBeGreaterThan(0);
      expect(await refusal(request(http.post('/enrollments', { courseId: course.id, employeeId: 2 })))).toBe('allowed');
      expect(await refusal(request(http.get('/candidates')))).toContain('403');
      expect(await refusal(request(http.patch('/time-off-requests/4', { status: 'Approved' })))).toContain('403');
      expect(await refusal(request(http.patch('/employees/2', { level: 'Lead' })))).toContain('403');
    });
  });

  describe('employee details', () => {
    it("should send phone and personal email only to HR and the person themselves", async () => {
      // HR sees everyone's.
      expect((await request(http.get<Employee>('/employees/2'))).phone).toBeDefined();

      await signIn('employee@acme.com');
      const everyone = await request(http.get<Employee[]>('/employees'));
      const others = everyone.filter((e) => e.id !== 15);
      expect(others.every((e) => e.phone === undefined && e.personalEmail === undefined)).toBeTrue();
      // The directory itself stays complete.
      expect(others.every((e) => !!e.firstName && !!e.email)).toBeTrue();
      const own = everyone.find((e) => e.id === 15)!;
      expect(own.phone).toBeDefined();
      expect(own.personalEmail).toBeDefined();
      expect((await request(http.get<Employee>('/employees/2'))).phone).toBeUndefined();

      // A lead can edit people, but still doesn't get their private details back.
      await signIn('lead@acme.com');
      const updated = await request(http.patch<Employee>('/employees/2', { level: 'Lead' }));
      expect(updated.level).toBe('Lead');
      expect(updated.phone).toBeUndefined();
    });

    it("should not let a filter probe someone else's private details", async () => {
      const liam = await request(http.get<Employee>('/employees/2'));
      await signIn('employee@acme.com');
      expect(await request(http.get<Employee[]>(`/employees?phone=${encodeURIComponent(liam.phone!)}`))).toEqual([]);
      expect(await request(http.get<Employee[]>(`/employees?personalEmail_like=${liam.personalEmail!.slice(0, 4)}`))).toEqual([]);
      // Their own still matches.
      const own = await request(http.get<Employee[]>('/employees?phone_like=7946 0115'));
      expect(own.map((e) => e.id)).toEqual([15]);
    });

    it('should treat a PUT that leaves private details out as changing them', async () => {
      const liam = await request(http.get<Employee>('/employees/2'));
      const { phone, personalEmail, ...rest } = liam;
      await signIn('lead@acme.com');
      await expectError(request(http.put('/employees/2', { ...rest, level: 'Lead' })), 403);

      await signIn('admin@acme.com');
      expect((await request(http.get<Employee>('/employees/2'))).phone).toBe(phone);
    });

    it('should give every seeded person a start date, location, phone and personal email', async () => {
      const employees = await request(http.get<Employee[]>('/employees'));
      for (const person of employees) {
        expect(person.startDate).withContext(person.firstName).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(person.startDate! <= daysFromToday(0)).withContext(person.firstName).toBeTrue();
        expect(['London', 'Lisbon', 'Berlin', 'Remote']).withContext(person.firstName).toContain(person.location!);
        expect(person.phone).withContext(person.firstName).toMatch(/^\+44 20 7946 0\d{3}$/);
        expect(person.personalEmail).withContext(person.firstName).toMatch(/@example\.com$/);
      }
    });

    it('should give everyone but the two heads of team a manager who exists', async () => {
      const employees = await request(http.get<Employee[]>('/employees'));
      const ids = new Set(employees.map((e) => e.id));
      const heads = employees.filter((e) => !e.managerId).map((e) => e.firstName);
      expect(heads.sort()).toEqual(['Olivia', 'Sophia']);
      expect(employees.every((e) => !e.managerId || ids.has(e.managerId))).toBeTrue();
    });

    it('should fill details into seeded people saved before details existed', () => {
      const old = createDemoDatabase();
      old.employees = old.employees.map(({ startDate, location, managerId, phone, personalEmail, department, jobTitle, ...rest }) => rest);
      old.employees[1] = { ...old.employees[1], firstName: 'Renamed' };
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const employees = (migrated as unknown as { db: { employees: Employee[] } }).db.employees;
      expect(employees[0].location).toBe(seed.employees[0].location);
      expect(employees[2].managerId).toBe(seed.employees[2].managerId);
      expect(employees[0].department).toBe('Engineering');
      expect(employees[0].jobTitle).toBe('Head of Engineering');
      // Somebody the visitor changed is left exactly as they left it.
      expect(employees[1].firstName).toBe('Renamed');
      expect(employees[1].startDate).toBeUndefined();
    });
  });

  describe('employee records', () => {
    const hire = { firstName: 'New', lastName: 'Person', email: 'new.person@acme.com', position: 'QA', level: 'Junior' };

    it('should refuse a record that makes no sense, on creation and on edit', async () => {
      await expectError(request(http.post('/employees', { firstName: 'Only' })), 422);
      await expectError(request(http.post('/employees', { ...hire, managerId: 999 })), 422);
      await expectError(request(http.patch('/employees/2', { level: 'Emperor' })), 422);
      await expectError(request(http.patch('/employees/2', { managerId: 2 })), 422);
      // Liam reports to Olivia, so she can't report to him.
      await expectError(request(http.patch('/employees/1', { managerId: 2 })), 422);
    });

    it('should drop fields a person does not have', async () => {
      const { id } = await request(http.post<Employee>('/employees', { ...hire, isAdmin: true }));
      expect(Object.keys(backend['db'].employees.find(e => e.id === id)!)).not.toContain('isAdmin');
    });

    it("should never give a newcomer a leaver's id", async () => {
      const newest = Math.max(...seed.employees.map(e => e.id));
      await request(http.delete(`/employees/${newest}`));
      const { id } = await request(http.post<Employee>('/employees', hire));
      expect(id).toBe(newest + 1);
      await request(http.delete(`/employees/${id}`));
      expect((await request(http.post<Employee>('/employees', hire))).id).toBe(newest + 2);
    });

    it("should pass a leaver's reports up to their manager, and log it", async () => {
      // Henry reports to Evelyn, who reports to Olivia.
      const henry = seed.employees.find(e => e.id === 18)!;
      const evelyn = seed.employees.find(e => e.id === henry.managerId)!;
      await request(http.delete(`/employees/${evelyn.id}`));
      expect((await request(http.get<Employee>('/employees/18'))).managerId).toBe(evelyn.managerId!);
      const log = await request(http.get<AuditPage>('/audit-log?employeeId=18'));
      expect(log.entries[0].changes).toEqual([{ field: 'managerId', from: String(evelyn.id), to: String(evelyn.managerId) }]);
      // Nobody above the leaver: their reports are left at the top.
      await request(http.delete('/employees/1'));
      expect((await request(http.get<Employee>('/employees/18'))).managerId).toBeNull();
    });
  });

  describe('org structure', () => {
    it('should give every seeded person a department and a job title', async () => {
      const employees = await request(http.get<Employee[]>('/employees'));
      for (const person of employees) {
        expect(['Engineering', 'Design', 'Quality', 'Delivery']).withContext(person.firstName).toContain(person.department!);
        expect(person.jobTitle).withContext(person.firstName).toBeTruthy();
      }
    });

    it('should add departments and job titles to people saved before they existed, keeping their other details', () => {
      const old = createDemoDatabase();
      old.employees = old.employees.map(({ department, jobTitle, ...rest }) => rest);
      old.employees[2] = { ...old.employees[2], location: 'Berlin', managerId: 1 };
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const employees = (migrated as unknown as { db: { employees: Employee[] } }).db.employees;
      expect(employees[2].department).toBe('Design');
      expect(employees[2].jobTitle).toBe('Senior Product Designer');
      // What the visitor changed stays as they left it.
      expect(employees[2].location).toBe('Berlin');
      expect(employees[2].managerId).toBe(1);
    });
  });

  describe('leave balances', () => {
    // Fixed dates in a year the holiday calendar covers, so the sums don't move with today.
    const balancesOf = (employeeId: number, year = 2027) =>
      request(http.get<LeaveBalance[]>(`/leave-balances?employeeId=${employeeId}&year=${year}`));
    const balance = async (employeeId: number, type: LeaveBalance['type']) =>
      (await balancesOf(employeeId)).find((b) => b.type === type)!;
    const book = (employeeId: number, type: TimeOffRequest['type'], startDate: string, endDate: string) =>
      request(http.post<TimeOffRequest>('/time-off-requests', { employeeId, type, startDate, endDate }));
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };

    // The demo data books leave relative to today, so late in December employee 2's trip runs into
    // 2027 and would count against the balances below.
    beforeEach(async () => {
      const seeded = await request(http.get<TimeOffRequest[]>('/time-off-requests'));
      for (const { id } of seeded.filter((r) => r.employeeId === 2)) {
        await request(http.delete(`/time-off-requests/${id}`));
      }
    });

    it('should give a full allowance per tracked leave type', async () => {
      expect((await balancesOf(2)).map((b) => `${b.type} ${b.remaining}/${b.entitlement}`))
        .toEqual(['Vacation 25/25', 'Sick Leave 10/10', 'Other 3/3']);
    });

    it('should count working days only: weekends and the office\'s public holidays are free', async () => {
      // Fri 28 May – Tue 1 June 2027, with the London spring bank holiday on the Monday.
      await book(2, 'Vacation', '2027-05-28', '2027-06-01');
      expect(await balance(2, 'Vacation')).toEqual(jasmine.objectContaining({ pending: 2, taken: 0, remaining: 23 }));

      // The same dates in Lisbon, where that Monday is an ordinary working day.
      await book(8, 'Vacation', '2027-05-28', '2027-06-01');
      expect((await balance(8, 'Vacation')).pending).toBe(3);
    });

    it('should move days from pending to taken on approval, and give them back when declined', async () => {
      const first = await book(2, 'Vacation', '2027-06-07', '2027-06-08');
      const second = await book(2, 'Vacation', '2027-06-14', '2027-06-14');

      await request(http.patch(`/time-off-requests/${first.id}`, { status: 'Approved' }));
      expect(await balance(2, 'Vacation')).toEqual(jasmine.objectContaining({ taken: 2, pending: 1, remaining: 22 }));

      await request(http.patch(`/time-off-requests/${second.id}`, { status: 'Rejected' }));
      expect(await balance(2, 'Vacation')).toEqual(jasmine.objectContaining({ taken: 2, pending: 0, remaining: 23 }));
    });

    it('should refuse a booking for more days than are left', async () => {
      expect(await message(book(2, 'Other', '2027-06-07', '2027-06-10')))
        .toBe('422 This needs 4 days of personal leave in 2027, and only 3 of 3 are left.');

      await book(2, 'Other', '2027-06-07', '2027-06-08');
      expect(await message(book(2, 'Other', '2027-06-09', '2027-06-10')))
        .toBe('422 This needs 2 days of personal leave in 2027, and only 1 of 3 are left.');
      expect(await message(book(2, 'Other', '2027-06-09', '2027-06-09'))).toBe('allowed');
    });

    it('should refuse a booking that costs no leave or runs backwards', async () => {
      expect(await message(book(2, 'Vacation', '2027-06-12', '2027-06-13')))
        .toBe('422 Those dates are all weekends or public holidays, so no leave is needed.');
      expect(await message(book(2, 'Vacation', '2027-06-10', '2027-06-08')))
        .toBe("422 The last day can't be before the first day.");
      expect(await message(book(999, 'Vacation', '2027-06-08', '2027-06-08'))).toBe('400 Unknown employee');
    });

    it('should not limit leave types without an allowance', async () => {
      expect(await message(book(2, 'Maternity Leave', '2027-02-01', '2027-07-30'))).toBe('allowed');
    });

    it('should refuse to approve a request that has grown past the balance', async () => {
      const booked = await book(2, 'Other', '2027-06-07', '2027-06-09');
      await request(http.patch(`/time-off-requests/${booked.id}`, { endDate: '2027-06-11' }));

      const refusal = '422 This needs 5 days of personal leave in 2027, and only 3 of 3 are left.';
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Approved' })))).toBe(refusal);
      expect(await message(request(http.put(`/time-off-requests/${booked.id}`, { ...booked, endDate: '2027-06-11', status: 'Approved' }))))
        .toBe(refusal);
      // Declining it is always possible.
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Rejected' })))).toBe('allowed');
    });

    it('should refuse to grow approved leave past the balance', async () => {
      const booked = await book(2, 'Other', '2027-06-07', '2027-06-09');
      await request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Approved' }));
      const approved = { ...booked, status: 'Approved' };

      const refusal = '422 This needs 5 days of personal leave in 2027, and only 3 of 3 are left.';
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { endDate: '2027-06-11' })))).toBe(refusal);
      expect(await message(request(http.put(`/time-off-requests/${booked.id}`, { ...approved, endDate: '2027-06-11' }))))
        .toBe(refusal);
      expect(await balance(2, 'Other')).toEqual(jasmine.objectContaining({ taken: 3, remaining: 0 }));

      // Moving it to another type is checked against that type's balance.
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { type: 'Vacation' })))).toBe('allowed');
      // Shrinking it, or changing nothing that costs leave, is fine.
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { type: 'Other', endDate: '2027-06-08' }))))
        .toBe('allowed');
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Approved' })))).toBe('allowed');
      expect(await balance(2, 'Other')).toEqual(jasmine.objectContaining({ taken: 2, remaining: 1 }));
    });

    it('should reduce the allowance in the year somebody joins', async () => {
      // Charlotte joined 42 days ago, so her first year is a part of the full 25 days.
      const joined = seed.employees[14].startDate!;
      const [vacation] = await balancesOf(15, Number(joined.slice(0, 4)));
      expect(vacation.entitlement).toBeGreaterThan(0);
      expect(vacation.entitlement).toBeLessThan(25);
      expect((await balancesOf(15, Number(joined.slice(0, 4)) + 1))[0].entitlement).toBe(25);
    });

    it('should show people their own balances, and approvers those of the people they decide for', async () => {
      const people = async () => [...new Set((await request(http.get<LeaveBalance[]>('/leave-balances'))).map((b) => b.employeeId))];

      expect((await people()).length).toBe(permanentStaff.length);

      await signIn('employee@acme.com');
      expect(await people()).toEqual([15]);
      expect((await balancesOf(15)).length).toBe(3);
      expect(await message(balancesOf(2)))
        .toBe('403 You can only see leave balances for yourself and the people who report to you.');

      await signIn('lead@acme.com');
      expect((await people()).sort((a, b) => a - b)).toEqual([1, 2, 4, 6, 8, 11, 12, 15, 16, 17, 18]);
      expect(await message(balancesOf(18))).toBe('allowed');
      expect(await message(balancesOf(3))).toContain('403');

      // No People record and no approvals: nothing to show.
      await signIn('recruiter@acme.com');
      expect(await people()).toEqual([]);
    });

    it('should need a session and only answer reads', async () => {
      await expectError(request(http.post('/leave-balances', {})), 405);
      token = null;
      await expectError(request(http.get('/leave-balances')), 401);
    });

    it('should seed one-day absences on working days, so approving them costs a day', async () => {
      const requests = await request(http.get<TimeOffRequest[]>('/time-off-requests'));
      const moving = requests.find((r) => r.id === 5)!;
      expect(moving.startDate).toBe(nextWorkingDay(daysFromToday(12), 'Lisbon'));
      expect(await message(request(http.patch('/time-off-requests/5', { status: 'Approved' })))).toBe('allowed');
    });

    it('should let every seeded pending request be approved', async () => {
      const requests = await request(http.get<TimeOffRequest[]>('/time-off-requests'));
      for (const pending of requests.filter((r) => r.status === 'Pending')) {
        expect(await message(request(http.patch(`/time-off-requests/${pending.id}`, { status: 'Approved' }))))
          .withContext(`request ${pending.id}`).toBe('allowed');
      }
    });
  });

  describe('compensation', () => {
    const today = daysFromToday(0);
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    const changes = (query = '') => request(http.get<SalaryChange[]>(`/salary-changes${query}`));
    const grants = (query = '') => request(http.get<StockGrant[]>(`/stock-grants${query}`));
    const ids = (rows: { employeeId: number }[]) => [...new Set(rows.map((r) => r.employeeId))].sort((a, b) => a - b);
    const proposal = (employeeId: number, baseSalary: number, extra: Record<string, unknown> = {}) => ({
      employeeId, baseSalary, currency: currencyFor(seed.employees.find((e) => e.id === employeeId)?.location),
      effectiveDate: daysFromToday(20), reason: 'Merit increase', ...extra,
    });
    const OUTSIDE_TEAM = '403 You can only do this for people who report to you.';

    describe('seed data', () => {
      it('should give everyone permanent a salary today, in the currency of where they work', () => {
        for (const person of permanentStaff) {
          const salary = currentSalary(seed['salary-changes'], person.id, today);
          expect(salary).withContext(person.firstName).toBeDefined();
          expect(salary!.currency).withContext(person.firstName).toBe(currencyFor(person.location));
          expect(seed['salary-changes'].find((c) => c.employeeId === person.id)!.reason).withContext(person.firstName).toBe('New hire');
        }
      });

      it('should have a band for every role and level in both currencies', () => {
        expect(seed['pay-bands'].length).toBe(32);
        expect(seed['pay-bands'].every((b) => b.max > b.min)).toBeTrue();
      });

      it('should grant options at the share price of the day, and never exercise more than vested', () => {
        for (const grant of seed['stock-grants']) {
          if (grant.kind === 'Stock options') {
            expect(grant.strikePrice).toBe(sharePriceOn(seed['share-prices'], grant.grantDate)?.pricePerShare ?? 0.85);
          }
          expect(grant.exercisedShares).toBeLessThanOrEqual(vestedShares(grant, today));
        }
      });

      it('should leave two raises waiting for HR and one declined', () => {
        expect(seed['salary-changes'].filter((c) => c.status === 'Pending').map((c) => c.employeeId)).toEqual([2, 5]);
        expect(seed['salary-changes'].filter((c) => c.status === 'Rejected').map((c) => c.employeeId)).toEqual([6]);
      });
    });

    describe('who sees whose pay', () => {
      it('should show HR everyone', async () => {
        expect(ids(await changes()).length).toBe(permanentStaff.length);
        expect(ids(await grants()).length).toBe(new Set(seed['stock-grants'].map((g) => g.employeeId)).size);
      });

      it('should show a lead their reporting line, not themselves or another team', async () => {
        await signIn('lead@acme.com');
        // Olivia (1) leads 2, 4, 6, 8, 11, 12, 15, 16, 17, and 18 through Evelyn. Her own record is hers, so she sees it too.
        expect(ids(await changes())).toEqual([1, 2, 4, 6, 8, 11, 12, 15, 16, 17, 18]);
        expect(await changes('?employeeId=3')).toEqual([]);
      });

      it('should show an employee only their own', async () => {
        await signIn('employee@acme.com');
        expect(ids(await changes())).toEqual([15]);
        expect(ids(await grants())).toEqual([15]);
        expect(await changes('?employeeId=2')).toEqual([]);
        const liams = seed['salary-changes'].find((c) => c.employeeId === 2)!;
        expect(await message(request(http.get(`/salary-changes/${liams.id}`)))).toContain('404');
      });

      it('should show people with no People record and no pay rights nothing', async () => {
        await signIn('recruiter@acme.com');
        expect(await changes()).toEqual([]);
        expect(await grants()).toEqual([]);
      });

      it('should let everyone read the bands and the share price, and only HR change them', async () => {
        await signIn('employee@acme.com');
        expect((await request(http.get<PayBand[]>('/pay-bands'))).length).toBe(32);
        expect((await request(http.get<SharePrice[]>('/share-prices'))).length).toBe(5);
        expect(await message(request(http.patch('/pay-bands/1', { max: 999_999 })))).toBe("403 Your role can't change pay or equity.");
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/share-prices', { pricePerShare: 99, effectiveDate: today })))).toBe("403 Your role can't change pay or equity.");
      });
    });

    describe('changing salaries', () => {
      it("should record HR's change at once, as decided by them", async () => {
        const saved = await request(http.post<SalaryChange>('/salary-changes', proposal(3, 80_000, { reason: 'Promotion' })));
        expect(saved).toEqual(jasmine.objectContaining({
          status: 'Approved', proposedBy: 'Alex Morgan', decidedBy: 'Alex Morgan', decidedAt: today,
        }));
      });

      it("should hold a lead's proposal for HR, whatever status it asks for", async () => {
        await signIn('lead@acme.com');
        const proposed = await request(http.post<SalaryChange>('/salary-changes', proposal(18, 60_000, { status: 'Approved', decidedBy: 'Me' })));
        expect(proposed.status).toBe('Pending');
        expect(proposed.proposedBy).toBe('Olivia Bennett');
        expect(proposed.decidedBy).toBeUndefined();

        // HR approves it: who proposed it stays, who decided it is recorded.
        await signIn('admin@acme.com');
        const approved = await request(http.patch<SalaryChange>(`/salary-changes/${proposed.id}`, { status: 'Approved', proposedBy: 'Someone else' }));
        expect(approved).toEqual(jasmine.objectContaining({ status: 'Approved', proposedBy: 'Olivia Bennett', decidedBy: 'Alex Morgan' }));
      });

      it('should not let a lead propose for themselves or another team, or decide anything', async () => {
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/salary-changes', proposal(1, 200_000))))).toBe(OUTSIDE_TEAM);
        expect(await message(request(http.post('/salary-changes', proposal(3, 90_000))))).toBe(OUTSIDE_TEAM);
        const liams = seed['salary-changes'].find((c) => c.employeeId === 2 && c.status === 'Pending')!;
        expect(await message(request(http.patch(`/salary-changes/${liams.id}`, { status: 'Approved' }))))
          .toBe("403 Your role can't change pay or equity.");
      });

      it('should let a lead withdraw a waiting proposal, but not remove a decided change', async () => {
        await signIn('lead@acme.com');
        const liams = seed['salary-changes'].filter((c) => c.employeeId === 2);
        const approved = liams.find((c) => c.status === 'Approved')!;
        const pending = liams.find((c) => c.status === 'Pending')!;
        expect(await message(request(http.delete(`/salary-changes/${approved.id}`)))).toBe("403 Your role can't change pay or equity.");
        expect(await message(request(http.delete(`/salary-changes/${pending.id}`)))).toBe('allowed');
      });

      it('should not let an employee propose their own raise', async () => {
        await signIn('employee@acme.com');
        expect(await message(request(http.post('/salary-changes', proposal(15, 90_000)))))
          .toBe("403 Your role can't see or propose other people's pay.");
      });

      it('should refuse a change that makes no sense', async () => {
        expect(await message(request(http.post('/salary-changes', proposal(2, -5))))).toBe('422 Enter a salary above zero.');
        expect(await message(request(http.post('/salary-changes', proposal(2, 90_000, { currency: 'JPY' })))))
          .toBe('422 Pay is in pounds (GBP) or euros (EUR).');
        expect(await message(request(http.post('/salary-changes', proposal(2, 90_000, { effectiveDate: '2026-13-01' })))))
          .toBe('422 Pick the day the new salary starts.');
        expect(await message(request(http.post('/salary-changes', proposal(999, 90_000))))).toBe('400 Unknown employee');
        const any = seed['salary-changes'][0];
        expect(await message(request(http.patch(`/salary-changes/${any.id}`, { status: 'Maybe' })))).toBe('400 Unknown status');
      });
    });

    describe('equity', () => {
      const grant = (extra: Record<string, unknown> = {}) => ({
        employeeId: 18, kind: 'Stock options', shares: 4_000, strikePrice: 9.4, grantDate: today, vestingStart: today,
        vestingMonths: 48, cliffMonths: 12, expirationDate: daysFromToday(3650), ...extra,
      });

      it('should let HR grant options, starting with none exercised', async () => {
        const saved = await request(http.post<StockGrant>('/stock-grants', grant()));
        expect(saved.exercisedShares).toBe(0);
      });

      it('should not let anyone but HR grant equity', async () => {
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/stock-grants', grant())))).toBe("403 Your role can't change pay or equity.");
      });

      it('should record an exercise only up to what has vested', async () => {
        // Harper joined seven months ago: nothing has vested before the one-year cliff.
        const harpers = seed['stock-grants'].find((g) => g.employeeId === 13)!;
        expect(await message(request(http.patch(`/stock-grants/${harpers.id}`, { exercisedShares: 1 }))))
          .toBe('422 Only 0 of these options have vested, so no more can be exercised.');
        const liams = seed['stock-grants'].find((g) => g.employeeId === 2)!;
        expect(vestedShares(liams, today)).toBe(liams.shares);
        expect(await message(request(http.patch(`/stock-grants/${liams.id}`, { exercisedShares: 2_000 })))).toBe('allowed');
        expect(await message(request(http.patch(`/stock-grants/${liams.id}`, { exercisedShares: liams.shares + 1 }))))
          .toBe('422 Exercised shares have to be a whole number, no more than the grant.');
      });

      it('should refuse grants that make no sense', async () => {
        expect(await message(request(http.post('/stock-grants', grant({ cliffMonths: 60 }))))).toBe("422 The cliff can't be longer than vesting.");
        expect(await message(request(http.post('/stock-grants', grant({ kind: 'RSUs' })))))
          .toBe("422 RSUs don't have a strike price or an expiry date.");
        expect(await message(request(http.post('/stock-grants', grant({ employeeId: 999 }))))).toBe('400 Unknown employee');
      });
    });

    describe('bands and share prices', () => {
      it('should refuse a second band for the same role, level and currency', async () => {
        expect(await message(request(http.post('/pay-bands', { position: 'QA', level: 'Junior', currency: 'GBP', min: 1, max: 2 }))))
          .toBe('409 There is already a GBP band for Junior QA.');
        expect(await message(request(http.patch('/pay-bands/1', { min: 60_000, max: 50_000 }))))
          .toBe('422 The top of the band has to be above the bottom.');
        expect(await message(request(http.patch('/pay-bands/1', { min: 40_000, max: 55_000 })))).toBe('allowed');
      });

      it('should add a valuation', async () => {
        expect(await message(request(http.post('/share-prices', { pricePerShare: 11.25, effectiveDate: today, note: 'Series C' })))).toBe('allowed');
        expect(await message(request(http.post('/share-prices', { pricePerShare: 0, effectiveDate: today }))))
          .toBe('422 Enter a price per share above zero.');
      });
    });

    it("should remove someone's pay and equity with them", async () => {
      await request(http.delete('/employees/2'));
      expect(await changes('?employeeId=2')).toEqual([]);
      expect(await grants('?employeeId=2')).toEqual([]);
    });

    it('should add pay to demo data saved before it existed, for the people still there', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown> & { employees: Employee[] };
      for (const key of ['pay-bands', 'salary-changes', 'stock-grants', 'share-prices']) delete old[key];
      old.employees = old.employees.filter((e) => e.id !== 2);
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db['pay-bands'].length).toBe(32);
      expect(db['share-prices'].length).toBe(5);
      expect(db['salary-changes'].some((c) => c.employeeId === 2)).toBeFalse();
      expect(db['salary-changes'].some((c) => c.employeeId === 3)).toBeTrue();
      expect(db['stock-grants'].some((g) => g.employeeId === 2)).toBeFalse();
    });
  });

  describe('performance', () => {
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    const reviews = (query = '') => request(http.get<Review[]>(`/reviews${query}`));
    const goals = (query = '') => request(http.get<Goal[]>(`/goals${query}`));
    /** A person's review in the open year-end cycle. */
    const reviewOf = (employeeId: number) => seed.reviews.find((r) => r.cycleId === 2 && r.employeeId === employeeId)!;
    const patch = (id: number, body: unknown) => request(http.patch<Review>(`/reviews/${id}`, body));
    const answers = { rating: 4, highlights: 'Shipped it.', growth: 'Mentor more.' };
    const ids = (rows: { employeeId: number }[]) => [...new Set(rows.map((r) => r.employeeId))].sort((a, b) => a - b);
    const OUTSIDE_TEAM = '403 You can only do this for people who report to you.';

    describe('seed data', () => {
      it('should give everyone a review in the open cycle, with their manager as reviewer', () => {
        expect(seed['review-cycles'].filter((c) => c.status === 'Open').length).toBe(1);
        for (const person of permanentStaff) {
          const review = reviewOf(person.id);
          expect(review).withContext(person.firstName).toBeDefined();
          expect(review.reviewerId).withContext(person.firstName).toBe(person.managerId ?? undefined);
        }
      });

      it('should have Charlotte still to write hers, and three of Olivia\'s reports waiting on her', async () => {
        await signIn('lead@acme.com');
        const waiting = (await reviews('?cycleId=2')).filter((r) => r.stage === 'Manager review').map((r) => r.employeeId).sort((a, b) => a - b);
        expect(waiting).toEqual([2, 4, 11]);
        await signIn('employee@acme.com');
        expect((await reviews('?cycleId=2'))[0].stage).toBe('Self review');
      });
    });

    describe('who sees what', () => {
      it('should show a person only their own reviews and goals', async () => {
        await signIn('employee@acme.com');
        expect(ids(await reviews())).toEqual([15]);
        expect(ids(await goals())).toEqual([15]);
        expect(await message(request(http.get(`/reviews/${reviewOf(2).id}`)))).toContain('404');
      });

      it("should show a lead their reporting line's, and their own", async () => {
        await signIn('lead@acme.com');
        expect(ids(await reviews('?cycleId=2'))).toEqual([1, 2, 4, 6, 8, 11, 12, 15, 16, 17, 18]);
        expect(await reviews('?employeeId=3')).toEqual([]);
      });

      it("should keep the manager's side from the person until it is shared", async () => {
        const id = reviewOf(15).id;
        await signIn('employee@acme.com');
        await patch(id, { self: answers, submit: true });
        await signIn('lead@acme.com');
        await patch(id, { manager: { ...answers, highlights: 'Draft' } });
        expect((await request(http.get<Review>(`/reviews/${id}`))).manager?.highlights).toBe('Draft');

        await signIn('employee@acme.com');
        expect((await request(http.get<Review>(`/reviews/${id}`))).manager).toBeUndefined();
        await signIn('lead@acme.com');
        await patch(id, { manager: answers, submit: true });
        await signIn('employee@acme.com');
        expect((await request(http.get<Review>(`/reviews/${id}`))).manager?.rating).toBe(4);
      });

      it("should keep a manager's draft from every other reviewer, and let each keep their own", async () => {
        const id = backend['db'].reviews.find(r => r.employeeId === 2 && r.cycleId === 2)!.id;
        const draft = (highlights: string) => ({ manager: { rating: 2, highlights, growth: '' } });
        await signIn('lead@acme.com');
        await request(http.patch(`/reviews/${id}`, draft('From Olivia')));

        await signIn('admin@acme.com');
        const seen = await request(http.get<Review>(`/reviews/${id}`));
        expect(seen.manager).toBeUndefined();
        expect(JSON.stringify(seen)).not.toContain('Olivia');
        await request(http.patch(`/reviews/${id}`, draft('From Alex')));
        expect((await request(http.get<Review>(`/reviews/${id}`))).manager!.highlights).toBe('From Alex');

        await signIn('lead@acme.com');
        expect((await request(http.get<Review>(`/reviews/${id}`))).manager!.highlights).toBe('From Olivia');
        await request(http.patch(`/reviews/${id}`, { manager: { rating: 4, highlights: 'Good', growth: 'More' }, submit: true }));

        await signIn('admin@acme.com');
        const shared = await request(http.get<Review>(`/reviews/${id}`));
        expect(shared.manager!.highlights).toBe('Good');
        expect(JSON.stringify(backend['db'].reviews)).not.toContain('From Alex');
      });

      it('should leave a draft saved before drafts had authors to the reviewer', async () => {
        const review = backend['db'].reviews.find(r => r.employeeId === 2 && r.cycleId === 2)!;
        review.manager = { highlights: 'Old draft', growth: '' };
        expect((await request(http.get<Review>(`/reviews/${review.id}`))).manager).toBeUndefined();
        await signIn('lead@acme.com');
        expect((await request(http.get<Review>(`/reviews/${review.id}`))).manager!.highlights).toBe('Old draft');
      });

      it("should keep a person's draft self review from their reviewer", async () => {
        await signIn('employee@acme.com');
        await patch(reviewOf(15).id, { self: { ...answers, highlights: 'Draft' } });
        await signIn('lead@acme.com');
        expect((await request(http.get<Review>(`/reviews/${reviewOf(15).id}`))).self).toBeUndefined();
        await signIn('employee@acme.com');
        expect((await request(http.get<Review>(`/reviews/${reviewOf(15).id}`))).self?.highlights).toBe('Draft');
      });

      it('should not show anyone without a People record or review rights any reviews', async () => {
        await signIn('recruiter@acme.com');
        expect(await reviews()).toEqual([]);
        expect(await goals()).toEqual([]);
      });
    });

    describe('writing a review', () => {
      it('should take a person through self review, manager review, sharing and acknowledging', async () => {
        const id = reviewOf(15).id;
        await signIn('employee@acme.com');
        expect(await message(patch(id, { self: { ...answers, rating: undefined }, submit: true }))).toBe('422 Choose a rating before you submit.');
        const submitted = await patch(id, { self: answers, submit: true });
        expect(submitted.stage).toBe('Manager review');
        expect(submitted.self).toEqual(jasmine.objectContaining({ author: 'Charlotte Dubois', submittedAt: daysFromToday(0) }));
        expect(await message(patch(id, { self: answers }))).toBe('409 The self review has already been submitted.');
        expect(await message(patch(id, { acknowledge: true }))).toBe('409 There is nothing to acknowledge until the review is shared.');

        await signIn('lead@acme.com');
        const shared = await patch(id, { manager: answers, submit: true });
        expect(shared.stage).toBe('Shared');
        expect(shared.manager?.author).toBe('Olivia Bennett');
        expect(await message(patch(id, { manager: answers }))).toBe('409 This review has already been shared.');

        await signIn('employee@acme.com');
        expect((await patch(id, { acknowledge: true })).stage).toBe('Acknowledged');
        expect(await message(patch(id, { acknowledge: true }))).toBe('409 This review is already acknowledged.');
      });

      it('should only let the person write or acknowledge their own side', async () => {
        await signIn('lead@acme.com');
        expect(await message(patch(reviewOf(15).id, { self: answers }))).toBe('403 Only the person being reviewed writes their self review.');
        expect(await message(patch(reviewOf(1).id, { manager: answers }))).toBe("403 You can't write the manager's side of your own review.");
        expect(await message(patch(reviewOf(18).id, { acknowledge: true }))).toBe('403 Only the person being reviewed acknowledges it.');
      });

      it("should not let a lead review another team, or anyone review before the self review is in", async () => {
        await signIn('lead@acme.com');
        // Another team's review is as good as missing to her.
        expect(await message(patch(reviewOf(9).id, { manager: answers }))).toContain('404');
        expect(await message(patch(reviewOf(15).id, { manager: answers })))
          .toBe("409 The manager's review opens once the self review is in, or once it is due.");
        await signIn('employee@acme.com');
        expect(await message(patch(reviewOf(15).id, { manager: answers }))).toBe("403 You can't write the manager's side of your own review.");
        await signIn('recruiter@acme.com');
        expect(await message(patch(reviewOf(15).id, { manager: answers }))).toContain('404');
      });

      it('should accept one step at a time, through PATCH only', async () => {
        await signIn('employee@acme.com');
        expect(await message(patch(reviewOf(15).id, { rating: 5 }))).toBe('400 Send one step: self, manager or acknowledge.');
        expect(await message(request(http.put(`/reviews/${reviewOf(15).id}`, {})))).toBe('405 Change a review one step at a time, with PATCH.');
        await signIn('admin@acme.com');
        expect(await message(request(http.post('/reviews', { cycleId: 2, employeeId: 1 })))).toBe('405 Reviews are created when a cycle starts.');
      });
    });

    describe('cycles', () => {
      const cycle = { name: 'Q1 check-in', periodStart: daysFromToday(1), periodEnd: daysFromToday(90), selfReviewDue: daysFromToday(95), managerReviewDue: daysFromToday(105) };

      it('should allow one open cycle at a time, and freeze a closed one', async () => {
        expect(await message(request(http.post('/review-cycles', cycle)))).toBe('409 Close the open cycle before starting another.');
        await request(http.patch('/review-cycles/2', { status: 'Closed' }));
        expect(await message(patch(reviewOf(2).id, { manager: answers }))).toBe('409 This review cycle is closed, so its reviews can no longer change.');
        expect(await message(request(http.patch('/review-cycles/2', { status: 'Open' })))).toBe("409 A closed cycle can't be reopened.");
      });

      it('should give everyone who had started a review when a cycle starts', async () => {
        await request(http.patch('/review-cycles/2', { status: 'Closed' }));
        const started = await request(http.post<ReviewCycle>('/review-cycles', { ...cycle, status: 'Closed', startedAt: 'x' }));
        expect(started.status).toBe('Open');
        expect(started.startedAt).toBe(daysFromToday(0));
        const created = await reviews(`?cycleId=${started.id}`);
        expect(created.length).toBe(permanentStaff.length);
        expect(created.every((r) => r.stage === 'Self review')).toBeTrue();

        // Removing the cycle removes its reviews.
        await request(http.delete(`/review-cycles/${started.id}`));
        expect(await reviews(`?cycleId=${started.id}`)).toEqual([]);
      });

      it('should let only HR run cycles, and check the dates', async () => {
        await request(http.patch('/review-cycles/2', { status: 'Closed' }));
        expect(await message(request(http.post('/review-cycles', { ...cycle, managerReviewDue: daysFromToday(90) }))))
          .toBe('422 Manager reviews are due after self reviews.');
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/review-cycles', cycle)))).toBe("403 Your role can't run review cycles.");
      });
    });

    describe('goals', () => {
      const goal = (employeeId: number, extra: Record<string, unknown> = {}) =>
        ({ employeeId, title: 'Ship it', dueDate: daysFromToday(30), progress: 20, status: 'On track', ...extra });

      it('should let people keep their own goals, stamped with who changed them', async () => {
        await signIn('employee@acme.com');
        const mine = await request(http.post<Goal>('/goals', goal(15)));
        expect(mine.updatedBy).toBe('Charlotte Dubois');
        const done = await request(http.patch<Goal>(`/goals/${mine.id}`, { progress: 100 }));
        expect(done.status).toBe('Done');
        expect(await message(request(http.post('/goals', goal(2))))).toBe("403 Your role can't review other people's performance.");
        expect(await message(request(http.patch(`/goals/${mine.id}`, { employeeId: 2 })))).toBe("403 Your role can't review other people's performance.");
        expect(await message(request(http.delete(`/goals/${mine.id}`)))).toBe('allowed');
      });

      it("should let a lead set their reports' goals, but not another team's", async () => {
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/goals', goal(18))))).toBe('allowed');
        expect(await message(request(http.post('/goals', goal(3))))).toBe(OUTSIDE_TEAM);
      });

      it('should refuse a goal that makes no sense', async () => {
        expect(await message(request(http.post('/goals', goal(2, { title: '' }))))).toBe('422 Give the goal a title.');
        expect(await message(request(http.post('/goals', goal(2, { progress: 150 }))))).toBe('422 Progress is a whole number from 0 to 100.');
        expect(await message(request(http.post('/goals', goal(999))))).toBe('400 Unknown employee');
      });
    });

    it("should remove someone's goals and reviews with them", async () => {
      await request(http.delete('/employees/2'));
      expect(await goals('?employeeId=2')).toEqual([]);
      expect(await reviews('?employeeId=2')).toEqual([]);
    });

    it('should add performance to demo data saved before it existed', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown> & { employees: Employee[] };
      for (const key of ['goals', 'review-cycles', 'reviews']) delete old[key];
      old.employees = old.employees.filter((e) => e.id !== 2);
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db['review-cycles'].length).toBe(2);
      expect(db.reviews.some((r) => r.employeeId === 2)).toBeFalse();
      expect(db.goals.some((g) => g.employeeId === 2)).toBeFalse();
      expect(db.goals.some((g) => g.employeeId === 15)).toBeTrue();
    });
  });

  describe('onboarding and offboarding', () => {
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    const journeys = (query = '') => request(http.get<Journey[]>(`/journeys${query}`));
    const tasks = (query = '') => request(http.get<JourneyTask[]>(`/journey-tasks${query}`));
    const ids = (rows: { employeeId: number }[]) => [...new Set(rows.map((r) => r.employeeId))].sort((a, b) => a - b);
    const journeyOf = (employeeId: number) => seed.journeys.find((j) => j.employeeId === employeeId)!;
    const taskOf = (employeeId: number, owner: JourneyTask['owner'], open = true) =>
      seed['journey-tasks'].find((t) => t.employeeId === employeeId && t.owner === owner && (!open || !t.doneAt))!;
    const tick = (id: number, done = true) => request(http.patch<JourneyTask>(`/journey-tasks/${id}`, { done }));

    describe('seed data', () => {
      it("should have Charlotte onboarding with her training overdue, Harper done and Elijah leaving", () => {
        expect(seed.journeys.map((j) => `${j.employeeId} ${j.kind} ${j.status}`))
          .toEqual(['15 Onboarding Active', '13 Onboarding Completed', '12 Offboarding Active']);
        const overdue = seed['journey-tasks'].filter((t) => t.employeeId === 15 && !t.doneAt && t.dueDate < daysFromToday(0));
        expect(overdue.map((t) => t.title)).toEqual(['Finish mandatory training']);
      });
    });

    describe('who sees and does what', () => {
      it('should show a person their own, a lead the people below them, and HR everyone', async () => {
        expect(ids(await journeys())).toEqual([12, 13, 15]);
        await signIn('lead@acme.com');
        expect(ids(await journeys())).toEqual([12, 15]);
        expect(ids(await tasks())).toEqual([12, 15]);
        await signIn('employee@acme.com');
        expect(ids(await journeys())).toEqual([15]);
        expect(await message(request(http.get(`/journeys/${journeyOf(12).id}`)))).toContain('404');
        await signIn('learning@acme.com');
        expect(await journeys()).toEqual([]);
      });

      it('should let each owner tick only their own tasks', async () => {
        await signIn('employee@acme.com');
        const done = await tick(taskOf(15, 'Employee').id);
        expect(done).toEqual(jasmine.objectContaining({ doneAt: daysFromToday(0), doneBy: 'Charlotte Dubois' }));
        expect(await message(tick(taskOf(15, 'Manager').id))).toBe("403 This task is for Charlotte's manager.");
        expect(await message(tick(taskOf(15, 'HR', false).id, false))).toBe('403 This task is for HR.');

        await signIn('lead@acme.com');
        expect(await message(tick(taskOf(12, 'Manager').id))).toBe('allowed');
        expect(await message(tick(taskOf(12, 'Employee').id))).toBe('403 This task is for Elijah.');
        expect(await message(tick(taskOf(12, 'HR').id))).toBe('403 This task is for HR.');

        await signIn('recruiter@acme.com');
        expect(await message(tick(taskOf(12, 'HR').id))).toBe('allowed');
      });

      it('should let only whoever runs journeys change a task or add one', async () => {
        await signIn('lead@acme.com');
        expect(await message(request(http.patch(`/journey-tasks/${taskOf(12, 'Manager').id}`, { title: 'Skip it' }))))
          .toBe("403 Your role can't run onboarding and offboarding.");
        expect(await message(request(http.post('/journey-tasks', { journeyId: journeyOf(12).id, title: 'x', owner: 'HR', dueDate: daysFromToday(1) }))))
          .toBe("403 Your role can't run onboarding and offboarding.");
        await signIn('recruiter@acme.com');
        const added = await request(http.post<JourneyTask>('/journey-tasks', {
          journeyId: journeyOf(12).id, employeeId: 99, title: 'Book a leaving lunch', owner: 'Manager', dueDate: daysFromToday(10), doneAt: 'x',
        }));
        // The person comes from the journey, and a new task starts open.
        expect(added.employeeId).toBe(12);
        expect(added.doneAt).toBeUndefined();
      });
    });

    describe('journeys', () => {
      it('should finish a journey with its last task, and reopen it if one is unticked', async () => {
        const open = seed['journey-tasks'].filter((t) => t.employeeId === 15 && !t.doneAt);
        for (const t of open) await tick(t.id);
        expect((await request(http.get<Journey>(`/journeys/${journeyOf(15).id}`))).status).toBe('Completed');
        await tick(open[0].id, false);
        expect((await request(http.get<Journey>(`/journeys/${journeyOf(15).id}`))).status).toBe('Active');
      });

      it('should start a journey with its checklist, one of each kind at a time', async () => {
        const started = await request(http.post<Journey>('/journeys', { employeeId: 10, kind: 'Offboarding', date: daysFromToday(30), status: 'Completed' }));
        expect(started).toEqual(jasmine.objectContaining({ status: 'Active', startedBy: 'Alex Morgan' }));
        expect((await tasks(`?journeyId=${started.id}`)).length).toBe(CONTRACT_OFFBOARDING_TEMPLATE.length);
        expect(await message(request(http.post('/journeys', { employeeId: 10, kind: 'Offboarding', date: daysFromToday(40) }))))
          .toBe('409 Mason already has offboarding under way.');
        expect(await message(request(http.post('/journeys', { employeeId: 10, kind: 'Leaving', date: daysFromToday(40) }))))
          .toBe('422 Choose onboarding or offboarding.');
        expect(await message(request(http.post('/journeys', { employeeId: 999, kind: 'Onboarding', date: daysFromToday(4) })))).toBe('400 Unknown employee');

        // Cancelling stops its tasks; removing it removes them.
        await request(http.patch(`/journeys/${started.id}`, { status: 'Cancelled' }));
        const [first] = await tasks(`?journeyId=${started.id}`);
        expect(await message(tick(first.id))).toBe('409 This journey was cancelled.');
        await request(http.delete(`/journeys/${started.id}`));
        expect(await tasks(`?journeyId=${started.id}`)).toEqual([]);
      });

      it("should not let a journey's person or kind change", async () => {
        expect(await message(request(http.patch(`/journeys/${journeyOf(12).id}`, { employeeId: 2 }))))
          .toBe("400 A journey's person and kind can't change. Cancel it and start another.");
      });

      it('should start onboarding for someone added with a start date', async () => {
        await signIn('recruiter@acme.com');
        const hire = await request(http.post<Employee>('/employees', {
          firstName: 'Nora', lastName: 'Fitzgerald', email: 'n@f.acme', position: 'Designer', level: 'Junior', startDate: daysFromToday(14),
        }));
        const [journey] = await journeys(`?employeeId=${hire.id}`);
        expect(journey).toEqual(jasmine.objectContaining({ kind: 'Onboarding', date: daysFromToday(14), startedBy: 'Priya Shah' }));
        expect((await tasks(`?journeyId=${journey.id}`)).length).toBe(12);

        const old = await request(http.post<Employee>('/employees', {
          firstName: 'Old', lastName: 'Hand', email: 'o@h.acme', position: 'QA', level: 'Senior', startDate: daysFromToday(-400),
        }));
        expect(await journeys(`?employeeId=${old.id}`)).toEqual([]);
      });

      it('should let only whoever runs journeys start or cancel one', async () => {
        await signIn('lead@acme.com');
        expect(await message(request(http.post('/journeys', { employeeId: 2, kind: 'Offboarding', date: daysFromToday(30) }))))
          .toBe("403 Your role can't run onboarding and offboarding.");
      });
    });

    it("should remove someone's journeys with them", async () => {
      await request(http.delete('/employees/12'));
      expect(await journeys('?employeeId=12')).toEqual([]);
      expect(await tasks('?employeeId=12')).toEqual([]);
    });

    it('should add journeys to demo data saved before they existed', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown> & { employees: Employee[] };
      for (const key of ['journeys', 'journey-tasks']) delete old[key];
      old.employees = old.employees.filter((e) => e.id !== 12);
      localStorage.setItem('acme-people-db', JSON.stringify(old));

      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db.journeys.map((j) => j.employeeId)).toEqual([15, 13]);
      expect(db['journey-tasks'].some((t) => t.employeeId === 12)).toBeFalse();
    });
  });

  describe('audit log', () => {
    const log = (query = '') => request(http.get<AuditPage>(`/audit-log${query}`));
    const latest = async () => (await log('?limit=1')).entries[0];
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };

    it('should record each change with who made it and what changed', async () => {
      await request(http.patch('/employees/2', { level: 'Lead' }));
      expect(await latest()).toEqual(jasmine.objectContaining({
        actor: 'Alex Morgan', actorEmail: 'admin@acme.com', actorRole: 'HR Administrator', action: 'Updated',
        entity: 'employees', entityId: 2, employeeId: 2, summary: 'Updated person Liam Chen',
        changes: [{ field: 'level', from: 'Senior', to: 'Lead' }],
      }));
      expect(Date.now() - Date.parse((await latest()).at)).toBeLessThan(60_000);
    });

    it('should record creations and removals', async () => {
      const course = await request(http.post<Course>('/courses', { title: 'Fire Safety', category: 'Compliance', format: 'Video', durationHours: 1, description: 'x', modules: ['a'] }));
      expect((await latest()).summary).toBe('Added course “Fire Safety”');
      await request(http.delete(`/courses/${course.id}`));
      expect((await latest())).toEqual(jasmine.objectContaining({ action: 'Deleted', summary: 'Removed course “Fire Safety”' }));
    });

    it('should not log reads, or changes that were turned down as invalid', async () => {
      const before = (await log()).total;
      await request(http.get('/employees'));
      await message(request(http.post('/goals', { employeeId: 2, title: '', dueDate: 'x', progress: 0, status: 'On track' })));
      expect((await log()).total).toBe(before);
    });

    it('should record refusals, naming the person they were about', async () => {
      await signIn('lead@acme.com');
      await message(request(http.patch('/employees/3', { level: 'Lead' })));
      await signIn('admin@acme.com');
      const refused = (await log('?action=Refused')).entries[0];
      expect(refused).toEqual(jasmine.objectContaining({
        actor: 'Olivia Bennett', entity: 'employees', entityId: 3, employeeId: 3,
        summary: 'Refused: You can only do this for people who report to you.',
      }));
    });

    it('should record sign-ins and failed sign-ins, and never a password', async () => {
      token = null;
      await message(request(http.post('/api/auth/login', { email: 'lead@acme.com', password: 'hunter2' })));
      await signIn('admin@acme.com');
      const { entries } = await log('?entity=session&limit=2');
      expect(entries.map((e) => e.summary)).toEqual(['Signed in', 'Failed sign-in for lead@acme.com']);
      expect(entries[0].actor).toBe('Alex Morgan');
      expect(JSON.stringify((await log('?limit=500')).entries)).not.toContain('hunter2');
    });

    it('should record a sign-out', async () => {
      await request(http.post('/api/auth/logout', {}));
      await signIn('admin@acme.com');
      expect((await log('?entity=session&limit=2')).entries[1].summary).toBe('Signed out');
    });

    it('should filter, search and page, newest first', async () => {
      await request(http.patch('/employees/2', { level: 'Lead' }));
      await request(http.patch('/employees/4', { level: 'Lead' }));
      expect((await log('?employeeId=4')).entries.every((e) => e.employeeId === 4)).toBeTrue();
      expect((await log('?q=noah')).entries[0].summary).toBe('Updated person Noah Kowalski');
      const firstTwo = await log('?limit=2');
      const next = await log('?limit=2&offset=1');
      expect(next.entries[0].id).toBe(firstTwo.entries[1].id);
      expect(firstTwo.entries[0].id).toBeGreaterThan(firstTwo.entries[1].id);
      expect((await log(`?from=${daysFromToday(1)}`)).total).toBe(0);
    });

    it("should filter by the reader's own day, not the UTC one", async () => {
      // Just after midnight and just before it: one of the two is on another UTC day unless this machine is on UTC.
      const at = (h: number, m: number) => new Date(2026, 5, 10, h, m).toISOString();
      backend['db']['audit-log'] = [at(0, 5), at(23, 55)].map((time, i) => ({
        id: i + 1, at: time, actor: 'A', action: 'Updated' as const, entity: 'employees', summary: 'x',
      }));
      expect((await request(http.get<AuditPage>('/audit-log?from=2026-06-10&to=2026-06-10'))).total).toBe(2);
      expect((await request(http.get<AuditPage>('/audit-log?to=2026-06-09'))).total).toBe(0);
      expect((await request(http.get<AuditPage>('/audit-log?from=2026-06-11'))).total).toBe(0);
    });

    it('should be readable by HR only, and never changeable', async () => {
      expect(await message(request(http.delete('/audit-log')))).toBe('405 The audit log is read-only.');
      expect(await message(request(http.patch('/audit-log/1', {})))).toContain('404');
      await signIn('lead@acme.com');
      expect(await message(log())).toBe("403 Your role can't read the audit log.");
    });

    it('should start from the seed entries for data saved before the log existed', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown>;
      delete old['audit-log'];
      localStorage.setItem('acme-people-db', JSON.stringify(old));
      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      expect((migrated as unknown as { db: typeof seed }).db['audit-log'].length).toBe(seed['audit-log'].length);
    });
  });

  describe('documents', () => {
    const docs = (query = '') => request(http.get<DocumentRecord[]>(`/documents${query}`));
    const file = (id: number) => request(http.get<{ content: string; fileName: string; mimeType: string }>(`/documents/${id}/content`));
    const pdf = makePdf('Certificate', ['Passed']);
    const upload = (extra: Record<string, unknown> = {}) => ({
      employeeId: 15, title: 'AWS certificate', fileName: 'aws.pdf', category: 'Certificate', mimeType: 'application/pdf',
      size: pdf.length, content: toDataUrl(pdf, 'application/pdf'), ...extra,
    });
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    const docOf = (employeeId: number | undefined, category: string) => seed.documents.find((d) => d.employeeId === employeeId && d.category === category)!;

    it('should show everyone the policies, and personal documents only to the person and HR', async () => {
      await signIn('employee@acme.com');
      const mine = await docs();
      expect(new Set(mine.map((d) => d.employeeId ?? 'company'))).toEqual(new Set(['company', 15]));
      await signIn('lead@acme.com');
      expect((await docs()).filter((d) => d.employeeId !== undefined).every((d) => d.employeeId === 1)).toBeTrue();
      expect(await message(file(docOf(15, 'Payslip').id))).toContain('404');
      await signIn('admin@acme.com');
      expect((await docs('?employeeId=15')).length).toBe(4);
    });

    it('should never list a file, only fetch it on its own, logging personal ones', async () => {
      expect((await docs()).some((d) => 'content' in d)).toBeFalse();
      const payslip = docOf(15, 'Payslip');
      const fetched = await file(payslip.id);
      expect(fetched.mimeType).toBe('application/pdf');
      expect(atob(fetched.content.split(',')[1]).startsWith('%PDF-')).toBeTrue();
      const entry = (await request(http.get<AuditPage>('/audit-log?limit=1'))).entries[0];
      expect(entry).toEqual(jasmine.objectContaining({ action: 'Downloaded', employeeId: 15, summary: `Downloaded document “${payslip.title}” for Charlotte Dubois` }));
      expect(JSON.stringify(entry)).not.toContain('base64');
    });

    it('should let people file their own certificates and identity documents, and remove them again', async () => {
      await signIn('employee@acme.com');
      const filed = await request(http.post<DocumentRecord>('/documents', upload({ uploadedBy: 'HR', uploadedAt: '2000-01-01', fileName: '../../secret.pdf' })));
      expect(filed).toEqual(jasmine.objectContaining({ uploadedBy: 'Charlotte Dubois', uploadedAt: daysFromToday(0), uploadedById: 15, fileName: 'secret.pdf' }));
      expect('content' in filed).toBeFalse();
      expect(await message(request(http.delete(`/documents/${filed.id}`)))).toBe('allowed');
      // HR's documents about her stay put.
      expect(await message(request(http.delete(`/documents/${docOf(15, 'Payslip').id}`)))).toBe("403 Your role can't file other people's documents.");
    });

    it("should leave contracts, payslips, policies and other people's documents to HR", async () => {
      await signIn('employee@acme.com');
      const refusal = '403 Only HR files contracts, payslips and policies, or documents for someone else.';
      expect(await message(request(http.post('/documents', upload({ category: 'Payslip' }))))).toBe(refusal);
      expect(await message(request(http.post('/documents', upload({ employeeId: 2 }))))).toBe(refusal);
      expect(await message(request(http.post('/documents', upload({ employeeId: undefined, category: 'Policy' }))))).toBe(refusal);
      await signIn('admin@acme.com');
      expect(await message(request(http.post('/documents', upload({ employeeId: 2, category: 'Payslip' }))))).toBe('allowed');
    });

    it('should refuse files that are not what they claim', async () => {
      const html = '<script>alert(1)</script>';
      expect(await message(request(http.post('/documents', upload({ content: toDataUrl(html, 'application/pdf'), size: html.length })))))
        .toBe("422 That file isn't really a PDF.");
      expect(await message(request(http.post('/documents', upload({ mimeType: 'text/html', fileName: 'x.html' })))))
        .toBe('422 Upload a PDF, PNG, JPEG or plain-text file.');
      expect(await message(request(http.post('/documents', upload({ employeeId: 999 }))))).toBe('400 Unknown employee');
    });

    it('should stop when the demo storage is full', async () => {
      const big = 'x'.repeat(500 * 1024);
      const text = (i: number) => upload({ mimeType: 'text/plain', fileName: `f${i}.txt`, content: toDataUrl(big, 'text/plain'), size: big.length });
      let last = 'allowed';
      for (let i = 0; i < 8 && last === 'allowed'; i++) last = await message(request(http.post('/documents', text(i))));
      expect(last).toBe('413 Document storage is full (3.0 MB in this demo). Remove a document first.');
    });

    it('should let each person acknowledge a policy once, and log it', async () => {
      const policy = seed.documents.find((d) => d.title === 'Code of conduct')!;
      await signIn('employee@acme.com');
      const acked = await request(http.patch<DocumentRecord>(`/documents/${policy.id}`, { acknowledge: true }));
      expect(acked.acknowledgements!.at(-1)).toEqual({ employeeId: 15, at: daysFromToday(0) });
      expect(await message(request(http.patch(`/documents/${policy.id}`, { acknowledge: true })))).toBe("409 You've already acknowledged this.");
      expect(await message(request(http.patch(`/documents/${policy.id}`, { title: 'Mine now' }))))
        .toBe('400 Documents only change by being acknowledged. Upload a new one to replace it.');
      const expenses = seed.documents.find((d) => d.title === 'Expenses policy')!;
      expect(await message(request(http.patch(`/documents/${expenses.id}`, { acknowledge: true })))).toBe("409 This document doesn't need acknowledging.");
      await signIn('recruiter@acme.com');
      expect(await message(request(http.patch(`/documents/${policy.id}`, { acknowledge: true })))).toBe('403 Only people in the directory acknowledge policies.');
      await signIn('admin@acme.com');
      expect((await request(http.get<AuditPage>('/audit-log?q=acknowledged&limit=1'))).entries[0].summary).toBe('Acknowledged document “Code of conduct”');
    });

    it("should remove someone's documents with them", async () => {
      await request(http.delete('/employees/15'));
      expect(await docs('?employeeId=15')).toEqual([]);
    });

    it('should add documents to demo data saved before they existed', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown> & { employees: Employee[] };
      delete old['documents'];
      old.employees = old.employees.filter((e) => e.id !== 15);
      localStorage.setItem('acme-people-db', JSON.stringify(old));
      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db.documents.some((d) => d.employeeId === 15)).toBeFalse();
      expect(db.documents.filter((d) => d.employeeId === undefined).length).toBe(3);
    });
  });

  describe('surveys', () => {
    const surveys = () => request(http.get<Survey[]>('/surveys'));
    const results = (id: number) => request(http.get<SurveyResults>(`/surveys/${id}/results`));
    const answerAll = (survey: { questions: { id: string; kind: string }[] }, score = 4) =>
      Object.fromEntries(survey.questions.filter((q) => q.kind !== 'text').map((q) => [q.id, q.kind === 'enps' ? 8 : score]));
    const respond = (id: number, answers: unknown) => request(http.post(`/surveys/${id}/responses`, { answers }));
    const open = () => seed.surveys.find((s) => s.status === 'Open')!;
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };

    it('should show drafts to HR only, and a department survey only to that department', async () => {
      expect((await surveys()).map((s) => s.status)).toEqual(['Closed', 'Open', 'Draft']);
      await signIn('employee@acme.com');
      expect((await surveys()).map((s) => s.title)).toEqual(['Q3 engagement pulse', 'Q4 engagement pulse']);
      await signIn('admin@acme.com');
      await request(http.patch('/surveys/3', { status: 'Open' }));
      await signIn('employee@acme.com');
      expect((await surveys()).length).toBe(3);
      await signIn('learning@acme.com');
      expect((await surveys()).length).toBe(2);
    });

    it('should say whether you answered and how many did, but never who', async () => {
      await signIn('employee@acme.com');
      const [, q4] = await surveys();
      expect(q4).toEqual(jasmine.objectContaining({ responded: false, responseCount: 9, eligible: 18 }));
      expect('respondents' in q4).toBeFalse();
    });

    it('should take each person\'s answers once, while open, and count them', async () => {
      await signIn('employee@acme.com');
      expect(await message(respond(2, { q1: 4 }))).toContain('422 Answer');
      expect(await message(respond(2, { ...answerAll(open()), comment: '  More focus time.  ' }))).toBe('allowed');
      expect(await message(respond(2, answerAll(open())))).toBe("409 You've already answered this survey.");
      expect((await surveys())[1]).toEqual(jasmine.objectContaining({ responded: true, responseCount: 10 }));
      expect(await message(respond(1, answerAll(open())))).toBe('409 This survey is closed.');
    });

    it('should not keep answers in the order they came', async () => {
      // Always picking the first position moves the newest answer off the end.
      spyOn(Math, 'random').and.returnValue(0);
      const open = backend['db'].surveys.find(s => s.status === 'Open')!;
      const answers = Object.fromEntries(open.questions.filter(q => q.kind !== 'text').map(q => [q.id, 5]));
      const count = backend['db']['survey-responses'].length;
      await signIn('employee@acme.com');
      await request(http.post(`/surveys/${open.id}/responses`, { answers: { ...answers, comment: 'Newest' } }));
      const stored = backend['db']['survey-responses'];
      expect(stored.length).toBe(count + 1);
      expect(stored.at(-1)!.answers['comment']).not.toBe('Newest');
      expect(stored.map(r => r.id)).toEqual(stored.map((_, i) => i + 1));
    });

    it('should refuse answers from people the survey is not for', async () => {
      await signIn('admin@acme.com');
      await request(http.patch('/surveys/3', { status: 'Open' }));
      await signIn('recruiter@acme.com');
      expect(await message(respond(2, answerAll(open())))).toBe('403 Only people in the directory answer surveys.');
      await signIn('learning@acme.com');
      expect(await message(respond(3, { q1: 4, q2: 4 }))).toContain('404');
    });

    it('should never hand back anyone\'s answers, only totals', async () => {
      await signIn('employee@acme.com');
      await respond(2, { ...answerAll(open()), comment: 'Only for HR to read' });
      await signIn('admin@acme.com');
      const live = await results(2);
      expect(live.responses).toBe(10);
      expect(live.comments).toContain('Only for HR to read');
      expect(JSON.stringify(live)).not.toContain('employeeId');
      expect(await message(request(http.get('/survey-responses')))).toContain('404');
      const entry = (await request(http.get<AuditPage>('/audit-log?limit=5'))).entries.find((e) => e.summary.startsWith('Answered'))!;
      expect(entry).toEqual(jasmine.objectContaining({ actor: 'Charlotte Dubois', summary: 'Answered survey “Q4 engagement pulse”' }));
      expect(JSON.stringify(entry)).not.toContain('Only for HR');
    });

    it('should share results with everyone once closed, without comments', async () => {
      await signIn('employee@acme.com');
      expect(await message(results(2))).toBe('403 Results are shared once the survey closes.');
      const closed = await results(1);
      expect(closed.responses).toBe(14);
      expect(closed.hidden).toBeFalse();
      expect(closed.comments).toEqual([]);
      expect(closed.byDepartment.every((g) => g.responses >= 3)).toBeTrue();
    });

    it('should let only HR write surveys, and only change the questions of a draft', async () => {
      const draft = { title: 'Pulse', questions: [{ id: 'q1', kind: 'scale', text: 'Fine?' }], audience: 'Everyone', closesAt: daysFromToday(10) };
      const created = await request(http.post<Survey>('/surveys', { ...draft, status: 'Open', respondents: [15] }));
      expect(created).toEqual(jasmine.objectContaining({ status: 'Draft', createdBy: 'Alex Morgan', responseCount: 0 }));
      expect(await message(request(http.patch(`/surveys/${open().id}`, { questions: draft.questions }))))
        .toBe("409 Questions and audience can't change once a survey is open: answers would stop matching them.");
      expect(await message(request(http.patch(`/surveys/${open().id}`, { title: 'Q4 pulse' })))).toBe('allowed');
      expect(await message(request(http.patch('/surveys/1', { title: 'Renamed' })))).toBe('409 A closed survey is kept as it was.');
      expect(await message(request(http.patch(`/surveys/${created.id}`, { status: 'Closed' }))))
        .toBe("409 A draft can't be closed. Open it first, or delete it.");
      expect(await message(request(http.delete(`/surveys/${open().id}`)))).toBe('409 A survey people have seen is kept. Close it instead.');
      expect(await message(request(http.delete(`/surveys/${created.id}`)))).toBe('allowed');
      await signIn('lead@acme.com');
      expect(await message(request(http.post('/surveys', draft)))).toBe("403 Your role can't run surveys.");
    });

    it('should close early, moving the closing day to today, and log it', async () => {
      const closed = await request(http.patch<Survey>(`/surveys/${open().id}`, { status: 'Closed' }));
      expect(closed).toEqual(jasmine.objectContaining({ status: 'Closed', closesAt: daysFromToday(0), closedAt: daysFromToday(0) }));
      expect((await request(http.get<AuditPage>('/audit-log?limit=1'))).entries[0].summary).toBe('Closed survey “Q4 engagement pulse”');
    });

    it('should add surveys to demo data saved before they existed', () => {
      const old = createDemoDatabase() as unknown as Record<string, unknown>;
      delete old['surveys'];
      delete old['survey-responses'];
      localStorage.setItem('acme-people-db', JSON.stringify(old));
      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db.surveys.length).toBe(3);
      expect(db['survey-responses'].length).toBe(23);
    });
  });

  describe('leave dates', () => {
    const book = (body: Record<string, unknown>) =>
      request(http.post<TimeOffRequest>('/time-off-requests', { employeeId: 2, type: 'Maternity Leave', ...body }));
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };

    it('should refuse dates that are not real, or a range longer than a year', async () => {
      expect(await message(book({ startDate: '0001-01-01', endDate: '9999-12-31' }))).toBe('422 Book at most a year at a time.');
      expect(await message(book({ startDate: '2027-02-30', endDate: '2027-03-01' }))).toBe('422 Pick a first and a last day.');
      expect(await message(book({ startDate: 'soon', endDate: '2027-03-01' }))).toBe('422 Pick a first and a last day.');
      expect(await message(book({ type: 'Holiday', startDate: '2027-06-07', endDate: '2027-06-07' }))).toBe('400 Unknown type of leave');
    });

    it('should check every edit, including to a pending request', async () => {
      const booked = await book({ type: 'Vacation', startDate: '2027-06-07', endDate: '2027-06-07' });
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { endDate: '9999-12-31' }))))
        .toBe('422 Book at most a year at a time.');
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { type: 'Sabbatical' })))).toBe('400 Unknown type of leave');
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Done' })))).toBe('400 Unknown status');
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { status: 'Rejected', startDate: 'x' }))))
        .toBe('422 Pick a first and a last day.');
      expect(await message(request(http.put(`/time-off-requests/${booked.id}`, { ...booked, endDate: '9999-12-31' }))))
        .toBe('422 Book at most a year at a time.');
      // A sensible change still goes through, and the comment alone is never checked.
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { endDate: '2027-06-08' })))).toBe('allowed');
      expect(await message(request(http.patch(`/time-off-requests/${booked.id}`, { comment: 'Moving house' })))).toBe('allowed');
    });

    it('should still answer quickly when saved data holds a huge range', async () => {
      const old = createDemoDatabase();
      old['time-off-requests'].push({ id: 999, employeeId: 2, type: 'Vacation', status: 'Pending', startDate: '0001-01-01', endDate: '9999-12-31' });
      localStorage.setItem('acme-people-db', JSON.stringify(old));
      const restored = TestBed.runInInjectionContext(() => new DemoBackend());
      restored.latency = 0;
      const started = performance.now();
      const balances = await firstValueFrom(restored.handle(new HttpRequest('GET', '/leave-balances?employeeId=2', {
        headers: new HttpHeaders({ Authorization: `Bearer ${token}` }),
      }))!);
      expect((balances as HttpResponse<LeaveBalance[]>).body!.length).toBe(3);
      expect(performance.now() - started).toBeLessThan(200);
    });
  });

  describe('benefits', () => {
    const elections = (query = '') => request(http.get<BenefitElection[]>(`/benefit-elections${query}`));
    const choose = (body: Record<string, unknown>) => request(http.post<BenefitElection>('/benefit-elections', body));
    const message = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'allowed';
      } catch (error) {
        const { status, error: body } = error as HttpErrorResponse;
        return `${status} ${body?.message ?? ''}`.trim();
      }
    };
    const window = () => seed['enrollment-windows'].find((w) => w.opensAt <= daysFromToday(0) && daysFromToday(0) <= w.closesAt)!;
    /** Closes every window, so only joiners and life events can choose. */
    const closeWindows = () => {
      const db = (backend as unknown as { db: typeof seed }).db;
      db['enrollment-windows'] = db['enrollment-windows'].filter((w) => w.closesAt < daysFromToday(0));
    };

    it('should show everyone the plans and windows, and choices only to the person and HR', async () => {
      expect((await request(http.get<BenefitPlan[]>('/benefit-plans'))).length).toBe(7);
      expect((await request(http.get<EnrollmentWindow[]>('/enrollment-windows'))).length).toBe(2);
      expect(new Set((await elections()).map((e) => e.employeeId)).size).toBe(permanentStaff.length);
      await signIn('employee@acme.com');
      expect(new Set((await elections()).map((e) => e.employeeId))).toEqual(new Set([15]));
      await signIn('lead@acme.com');
      expect(await elections('?employeeId=2')).toEqual([]);
      expect((await request(http.get<BenefitPlan[]>('/benefit-plans'))).length).toBe(7);
    });

    it("should take a person's choice in an open window, from the window's start date, whatever was sent", async () => {
      await signIn('employee@acme.com');
      const saved = await choose({
        employeeId: 15, category: 'Dental', planId: 3, coverage: 'Me and partner',
        dependants: [{ name: 'Alex Dubois', relationship: 'Partner', dateOfBirth: '1995-04-12' }],
        effectiveFrom: '2000-01-01', reason: 'Because', submittedAt: '2000-01-01',
      });
      expect(saved).toEqual(jasmine.objectContaining({ effectiveFrom: window().effectiveFrom, reason: window().name, submittedAt: daysFromToday(0) }));
    });

    it('should refuse choices that make no sense', async () => {
      await signIn('employee@acme.com');
      expect(await message(choose({ employeeId: 15, category: 'Dental', planId: 3, coverage: 'Me and partner' })))
        .toBe("422 “Me and partner” needs your partner's details.");
      expect(await message(choose({ employeeId: 15, category: 'Pension', planId: 7, pensionPercent: 20 })))
        .toBe('422 Choose a contribution from 3% to 10%.');
      expect(await message(choose({ employeeId: 15, category: 'Dental', planId: 99, coverage: 'Just me' }))).toBe('422 Choose one of the plans on offer.');
    });

    it("should lock someone's benefits outside a window, until HR opens one after a life event", async () => {
      closeWindows();
      await signIn('employee@acme.com');
      expect(await message(choose({ employeeId: 15, category: 'Vision', planId: 4, coverage: 'Just me' })))
        .toContain("409 Your benefits can't change right now.");
      await signIn('admin@acme.com');
      const special = await request(http.post<SpecialEnrollment>('/special-enrollments', { employeeId: 15, reason: 'New baby or adoption', until: daysFromToday(20), grantedBy: 'Me' }));
      expect(special.grantedBy).toBe('Alex Morgan');
      await signIn('employee@acme.com');
      const saved = await choose({ employeeId: 15, category: 'Vision', planId: 4, coverage: 'Just me' });
      expect(saved.reason).toBe('New baby or adoption');
      expect(saved.effectiveFrom > daysFromToday(0)).toBeTrue();
    });

    it("should not let anyone choose for someone else but HR, or edit a choice", async () => {
      await signIn('lead@acme.com');
      expect(await message(choose({ employeeId: 2, category: 'Dental' }))).toBe("403 Your role can't run benefits enrollment.");
      await signIn('admin@acme.com');
      const recorded = await choose({ employeeId: 2, category: 'Dental', effectiveFrom: daysFromToday(30) });
      expect(recorded.planId).toBeUndefined();
      expect(await message(request(http.patch(`/benefit-elections/${recorded.id}`, { planId: 3 })))).toBe('405 Make a new choice instead: earlier ones are kept as history.');
    });

    it('should check windows and life events', async () => {
      expect(await message(request(http.post('/enrollment-windows', { ...window(), id: undefined })))).toBe('409 That overlaps another enrollment window.');
      expect(await message(request(http.post('/enrollment-windows', { name: 'x', opensAt: daysFromToday(100), closesAt: daysFromToday(90), effectiveFrom: daysFromToday(120) }))))
        .toBe("422 It can't close before it opens.");
      expect(await message(request(http.post('/special-enrollments', { employeeId: 15, reason: 'New baby or adoption', until: daysFromToday(90) }))))
        .toBe('422 A life-event window lasts up to 60 days.');
      await signIn('employee@acme.com');
      expect(await message(request(http.post('/special-enrollments', { employeeId: 15, reason: 'New baby or adoption', until: daysFromToday(9) }))))
        .toBe("403 Your role can't run benefits enrollment.");
    });

    it("should log a choice without its dependants' details", async () => {
      await signIn('employee@acme.com');
      await choose({ employeeId: 15, category: 'Dental', planId: 3, coverage: 'Me and partner', dependants: [{ name: 'Alex Dubois', relationship: 'Partner', dateOfBirth: '1995-04-12' }] });
      await signIn('admin@acme.com');
      const entry = (await request(http.get<AuditPage>('/audit-log?limit=5'))).entries.find((e) => e.entity === 'benefit-elections')!;
      expect(entry.summary).toBe('Added benefit choice (dental) for Charlotte Dubois');
      expect(JSON.stringify(entry)).not.toContain('Alex Dubois');
      expect(JSON.stringify(entry)).not.toContain('1995');
    });

    it("should remove someone's choices with them, and add benefits to older saved data", async () => {
      await request(http.delete('/employees/2'));
      expect(await elections('?employeeId=2')).toEqual([]);

      const old = createDemoDatabase() as unknown as Record<string, unknown>;
      for (const key of ['benefit-plans', 'enrollment-windows', 'benefit-elections', 'special-enrollments']) delete old[key];
      localStorage.setItem('acme-people-db', JSON.stringify(old));
      const migrated = TestBed.runInInjectionContext(() => new DemoBackend());
      const db = (migrated as unknown as { db: typeof seed }).db;
      expect(db['benefit-plans'].length).toBe(7);
      expect(db['benefit-elections'].length).toBe(seed['benefit-elections'].length);
    });
  });
});
