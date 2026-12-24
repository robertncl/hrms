import { HttpClient, HttpErrorResponse, HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { AuditPage } from '../infrastructure/types/audit';
import { Candidate } from '../infrastructure/types/candidate';
import { SalaryChange } from '../infrastructure/types/compensation';
import { Employee } from '../infrastructure/types/employee';
import { Contract, Job, Offer } from '../infrastructure/types/hiring';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { addMonths } from '../shared/functions/dates';
import { preStartChecks } from '../shared/functions/hiring';
import { offsetDate } from '../shared/functions/journeys';
import { DemoBackend, demoBackendInterceptor } from './demo-backend';
import { DEMO_PASSWORD, createDemoDatabase, daysFromToday } from './demo-data';

// Seeded: Kenji (8) waits for approval, Nora (9) accepted, Ines (11) has a contract offer out, Mason (10 in People) is contract staff.
describe('DemoBackend hiring', () => {
  let http: HttpClient;
  let backend: DemoBackend;
  let token: string | null = null;
  const withToken: HttpInterceptorFn = (req, next) => next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
  const request = <T>(observable: Observable<T>) => firstValueFrom(observable);
  const signIn = async (who: string) => {
    token = null;
    token = (await request(http.post<{ token: string }>('/api/auth/login', { email: `${who}@acme.com`, password: DEMO_PASSWORD }))).token;
  };
  const status = async (observable: Observable<unknown>) => {
    try {
      await request(observable);
      return 200;
    } catch (error) {
      return (error as HttpErrorResponse).status;
    }
  };
  const move = (id: number, action: string, reason?: string) => http.patch<Offer>(`/offers/${id}`, { action, reason });
  const candidate = (id: number) => request(http.get<Candidate>(`/candidates/${id}`));
  const tickAll = (id: number, type: 'Permanent' | 'Contract') =>
    request(http.patch(`/candidates/${id}`, { checks: Object.fromEntries(preStartChecks(type).map((name) => [name, true])) }));
  const boot = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([withToken, demoBackendInterceptor]))] });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(DemoBackend);
    backend.latency = 0;
  };

  beforeEach(async () => {
    localStorage.clear();
    boot();
    await signIn('admin');
  });
  afterEach(() => localStorage.clear());

  describe('jobs and candidates', () => {
    const job = { title: 'Data Engineer', position: 'Developer', level: 'Senior', department: 'Engineering', location: 'Remote', employmentType: 'Contract', openings: 1, hiringManagerId: 1 };

    it('should be for hiring roles only', async () => {
      await signIn('employee');
      for (const path of ['/jobs', '/offers', '/candidates']) expect(await status(http.get(path))).toBe(403);
      expect(await status(http.post('/jobs', job))).toBe(403);
      expect(await status(http.post('/candidates/9/hire', {}))).toBe(403);
    });

    it('should take candidates for open jobs, once each', async () => {
      await signIn('recruiter');
      const { id } = await request(http.post<Job>('/jobs', { ...job, hiredCount: 9 }));
      const person = { firstName: 'Ada', lastName: 'Byron', email: 'ada@mail.demo', source: 'Referral', jobId: id };
      const added = await request(http.post<Candidate>('/candidates', { ...person, status: 'Approved', offerAccepted: true, employeeId: 3 }));
      expect(added).toEqual(jasmine.objectContaining({ status: 'CV evaluation', offerAccepted: false, position: 'Developer', level: 'Senior', employmentType: 'Contract', jobTitle: 'Data Engineer' }));
      expect(added.employeeId).toBeUndefined();
      expect(await status(http.post('/candidates', { ...person, email: 'ADA@mail.demo' }))).toBe(409);
      const seen = await request(http.get<Job>(`/jobs/${id}`));
      expect([seen.candidateCount, seen.hiredCount]).toEqual([1, 0]);

      await request(http.patch(`/jobs/${id}`, { status: 'On hold' }));
      expect(await status(http.post('/candidates', { ...person, email: 'other@mail.demo' }))).toBe(409);
      expect(await status(http.delete(`/jobs/${id}`))).toBe(409);
    });

    it('should refuse jobs that make no sense', async () => {
      expect(await status(http.post('/jobs', { ...job, openings: 0 }))).toBe(422);
      expect(await status(http.post('/jobs', { ...job, status: 'Filled' }))).toBe(422);
      expect(await status(http.patch('/jobs/1', { employmentType: 'Contract' }))).toBe(409);
    });
  });

  describe('offers', () => {
    it('should need HR to approve before anything is sent', async () => {
      await signIn('lead');
      expect(await status(move(2, 'approve'))).toBe(403);
      expect(await status(move(2, 'send'))).toBe(409);
      expect(await status(http.patch('/candidates/8', { offerAccepted: true }))).toBe(409);
      expect(await status(http.patch('/offers/2', { baseSalary: 120_000 }))).toBe(409);
      expect(await status(http.patch('/offers/2', { action: 'accept' }))).toBe(409);

      await signIn('admin');
      expect(await status(move(2, 'return'))).toBe(422);
      const returned = await request(move(2, 'return', 'Bring it inside the band'));
      expect([returned.status, returned.reason]).toEqual(['Draft', 'Bring it inside the band']);

      await signIn('lead');
      await request(http.patch('/offers/2', { baseSalary: 94_000, status: 'Sent', approvedBy: 'Me' }));
      const submitted = await request(move(2, 'submit'));
      expect([submitted.status, submitted.baseSalary, submitted.approvedBy]).toEqual(['Awaiting approval', 94_000, undefined]);

      await signIn('admin');
      await request(move(2, 'approve'));
      await signIn('recruiter');
      expect((await request(move(2, 'send'))).status).toBe('Sent');
      await request(move(2, 'accept'));
      expect((await candidate(8)).offerAccepted).toBeTrue();
    });

    it("should approve HR's own offers as they are submitted", async () => {
      await request(move(2, 'withdraw'));
      const { id, status: _, ...terms } = backend['db'].offers.find((o) => o.id === 2)!;
      const offer = await request(http.post<Offer>('/offers', terms));
      expect(offer.id).not.toBe(id);
      expect(offer.status).toBe('Draft');
      const approved = await request(move(offer.id, 'submit'));
      expect([approved.status, approved.approvedBy]).toEqual(['Approved', 'Alex Morgan']);
      expect(await status(http.post('/offers', terms))).toBe(409);
    });

    it('should only make offers to people who got through the interview', async () => {
      const terms = structuredClone(backend['db'].offers[1]);
      expect(await status(http.post('/offers', { ...terms, candidateId: 1 }))).toBe(409);
      expect(await status(http.post('/offers', { ...terms, candidateId: 999 }))).toBe(422);
    });

    it("should not take an answer after the last day", async () => {
      backend['db'].offers.find((o) => o.id === 3)!.expiresAt = daysFromToday(-1);
      expect((await candidate(11)).offerStatus).toBe('Expired');
      expect(await status(move(3, 'accept'))).toBe(409);
      expect((await request(move(3, 'decline', 'Took another job'))).reason).toBe('Took another job');
    });

    it('should withdraw a live offer when the candidate is turned down', async () => {
      await request(http.patch('/candidates/9', { status: 'Rejected' }));
      const offer = await request(http.get<Offer>('/offers/1'));
      expect(offer.status).toBe('Withdrawn');
      expect((await candidate(9)).offerAccepted).toBeFalse();
      const log = await request(http.get<AuditPage>('/audit-log?entity=offers'));
      expect(log.entries[0].summary).toBe('Withdrew offer to Nora Fitzgerald');
    });
  });

  describe('joining', () => {
    it('should add a permanent hire on the terms they accepted, all at once', async () => {
      await signIn('recruiter');
      expect(await status(http.post('/candidates/9/hire', {}))).toBe(409);
      expect(await status(http.patch('/candidates/9', { checks: { Vibes: true } }))).toBe(422);
      await tickAll(9, 'Permanent');
      const { employeeId } = await request(http.post<Candidate>('/candidates/9/hire', {}));
      expect(await status(http.post('/candidates/9/hire', {}))).toBe(409);

      const offer = backend['db'].offers[0];
      const joined = await request(http.get<Employee>(`/employees/${employeeId}`));
      expect(joined).toEqual(jasmine.objectContaining({
        email: 'nora.fitzgerald@acme.com', jobTitle: offer.title, department: 'Design', managerId: 7, startDate: offer.startDate, employmentType: 'Permanent',
      }));
      const tasks = await request(http.get<JourneyTask[]>(`/journey-tasks?employeeId=${employeeId}`));
      expect(tasks.map((t) => t.title)).toContain('90-day review and end of probation');
      expect((await request(http.get<Job>('/jobs/7'))).status).toBe('Filled');
      // From now on the offer is Nora's pay, which a recruiter may not see.
      expect(await status(http.get('/offers/1'))).toBe(404);
      expect(await status(http.get(`/salary-changes?employeeId=${employeeId}`))).toBe(200);
      expect((await request(http.get<Offer[]>('/offers'))).some((o) => o.id === 1)).toBeFalse();

      await signIn('admin');
      const [salary] = await request(http.get<SalaryChange[]>(`/salary-changes?employeeId=${employeeId}`));
      expect(salary).toEqual(jasmine.objectContaining({ baseSalary: offer.baseSalary, reason: 'New hire', status: 'Approved', effectiveDate: offer.startDate }));
      const log = await request(http.get<AuditPage>(`/audit-log?employeeId=${employeeId}`));
      expect(log.entries.map((e) => e.entity)).toEqual(jasmine.arrayContaining(['employees', 'salary-changes']));
    });

    it('should bring contract staff in on a contract, with their own checklist and no salary', async () => {
      await request(move(3, 'accept'));
      expect(await status(http.patch('/candidates/11', { checks: { 'Bank and tax details received': true } }))).toBe(422);
      await tickAll(11, 'Contract');
      const employeeId = (await request(http.post<Candidate>('/candidates/11/hire', {}))).employeeId!;
      const joined = await request(http.get<Employee>(`/employees/${employeeId}`));
      const [contract] = await request(http.get<Contract[]>(`/contracts?employeeId=${employeeId}`));
      expect(joined.employmentType).toBe('Contract');
      expect(joined.contractEndsAt).toBe(contract.endDate);
      expect([contract.rate, contract.rateUnit, contract.company]).toEqual([520, 'Day', 'Northlight Talent']);
      expect(await request(http.get<unknown[]>(`/salary-changes?employeeId=${employeeId}`))).toEqual([]);

      const [journey] = await request(http.get<Journey[]>(`/journeys?employeeId=${employeeId}`));
      const titles = (await request(http.get<JourneyTask[]>(`/journey-tasks?journeyId=${journey.id}`))).map((t) => t.title);
      expect(titles).toContain('Raise the purchase order');
      expect(titles).not.toContain('90-day review and end of probation');
      // One of two openings taken.
      expect((await request(http.get<Job>('/jobs/2'))).status).toBe('Open');
    });

    it('should leave adding people to those who may, and give namesakes their own address', async () => {
      await tickAll(9, 'Permanent');
      await signIn('lead');
      expect(await status(http.post('/candidates/9/hire', {}))).toBe(403);
      backend['db'].employees[4].email = 'nora.fitzgerald@acme.com';
      await signIn('recruiter');
      const { employeeId } = await request(http.post<Candidate>('/candidates/9/hire', {}));
      expect((await request(http.get<Employee>(`/employees/${employeeId}`))).email).toBe('nora.fitzgerald2@acme.com');
    });
  });

  describe('contract staff', () => {
    it('should show rates only to people who may see their pay', async () => {
      const mason = async () => (await request(http.get<Contract[]>('/contracts?employeeId=10'))).at(-1);
      expect((await mason())!.rate).toBe(365);
      await signIn('recruiter');
      const seen = (await mason())!;
      expect(seen.endDate).toBe(daysFromToday(24));
      expect('rate' in seen).toBeFalse();
      // Mason reports to Sophia, not to Olivia.
      await signIn('lead');
      expect(await mason()).toBeUndefined();
      const listed = await request(http.get<Employee>('/employees/10'));
      expect(listed.employmentType).toBe('Contract');
      expect(listed.contractEndsAt).toBeUndefined();
    });

    it('should have no salary, equity, benefits, paid leave or reviews', async () => {
      expect(await status(http.post('/salary-changes', { employeeId: 10, baseSalary: 50_000, currency: 'GBP', effectiveDate: daysFromToday(1), reason: 'Correction', status: 'Approved' }))).toBe(422);
      expect(await status(http.post('/special-enrollments', { employeeId: 10, reason: 'New baby', until: daysFromToday(10) }))).toBe(422);
      expect(await request(http.get<unknown[]>('/leave-balances?employeeId=10'))).toEqual([]);
      expect(await status(http.post('/time-off-requests', { employeeId: 10, type: 'Vacation', startDate: addMonths(daysFromToday(0), 1), endDate: offsetDate(addMonths(daysFromToday(0), 1), 7) }))).toBe(422);
      expect(backend['db'].reviews.some((r) => r.employeeId === 10)).toBeFalse();
      backend['db']['review-cycles'].forEach((c) => (c.status = 'Closed'));
      await request(http.post('/review-cycles', { name: 'Next', periodStart: daysFromToday(-90), periodEnd: daysFromToday(0), selfReviewDue: daysFromToday(10), managerReviewDue: daysFromToday(20) }));
      expect(backend['db'].reviews.some((r) => r.employeeId === 10)).toBeFalse();
    });

    it('should be extended by HR with a new term that keeps the old ones', async () => {
      const endDate = addMonths(daysFromToday(25), 3);
      await signIn('recruiter');
      expect(await status(http.post('/contracts', { employeeId: 10, endDate }))).toBe(403);
      await signIn('admin');
      expect(await status(http.post('/contracts', { employeeId: 2, endDate }))).toBe(422);
      const next = await request(http.post<Contract>('/contracts', { employeeId: 10, endDate, rate: 380, startDate: '2020-01-01' }));
      expect(next).toEqual(jasmine.objectContaining({ startDate: daysFromToday(25), endDate, rate: 380, company: 'Tanaka Testing Ltd' }));
      expect((await request(http.get<Contract[]>('/contracts?employeeId=10'))).length).toBe(3);
      expect(await status(http.patch(`/contracts/${next.id}`, { rate: 1 }))).toBe(405);
    });

    it('should not be extended while they are leaving', async () => {
      const journey = await request(http.post<Journey>('/journeys', { employeeId: 10, kind: 'Offboarding', date: daysFromToday(24) }));
      const tasks = await request(http.get<JourneyTask[]>(`/journey-tasks?journeyId=${journey.id}`));
      expect(tasks.map((t) => t.title)).toContain('Approve the final timesheet');
      expect(await status(http.post('/contracts', { employeeId: 10, endDate: daysFromToday(90) }))).toBe(409);
    });
  });

  it('should pass open jobs and offers up when the manager on them leaves', async () => {
    const above = backend['db'].employees.find((e) => e.id === 7)!.managerId;
    await tickAll(9, 'Permanent');
    await request(http.delete('/employees/7'));
    const { employeeId } = await request(http.post<Candidate>('/candidates/9/hire', {}));
    expect((await request(http.get<Employee>(`/employees/${employeeId}`))).managerId ?? null).toBe(above ?? null);
  });

  it('should never give a removed candidate\'s id to someone else', async () => {
    const add = (email: string) => request(http.post<Candidate>('/candidates', { firstName: 'Ada', lastName: 'Byron', email, jobId: 1 }));
    const first = await add('one@mail.demo');
    await request(http.delete(`/candidates/${first.id}`));
    expect((await add('two@mail.demo')).id).toBe(first.id + 1);
  });

  it('should bring data saved before this forward, without turning anyone into contract staff', async () => {
    const { jobs: _j, offers: _o, contracts: _c, ...old } = createDemoDatabase();
    old.candidates = old.candidates.filter((c) => c.id !== 11).map(({ jobId: _id, source: _s, ...c }) => ({ ...c }));
    // Accepted by hand, so there are no terms on file.
    old.candidates.find((c) => c.id === 8)!.offerAccepted = true;
    spyOn(Storage.prototype, 'getItem').and.callFake((key: string) => (key.includes('session') ? null : JSON.stringify(old)));
    boot();
    const db = backend['db'];
    expect(db.contracts).toEqual([]);
    expect(db.candidates.find((c) => c.id === 9)).toEqual(jasmine.objectContaining({ jobId: 7, offerAccepted: true }));
    expect(db.offers.map((o) => o.candidateId)).toEqual([9]);
    expect(db.candidates.find((c) => c.id === 8)!.offerAccepted).toBeFalse();
  });
});
