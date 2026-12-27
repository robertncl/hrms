import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse, HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { DemoBackend, demoBackendInterceptor } from './demo-backend';
import { DemoDatabase, createDemoDatabase, daysFromToday } from './demo-data';
import { STORED_FIELDS } from './stored-fields';
import { courseProblem } from '../shared/functions/courses';
import { projectProblem } from '../shared/functions/projects';
import { planProblem } from '../shared/functions/benefits';
import { MAX_COMMENT_LENGTH } from '../infrastructure/types/time-off-request.type';

type AnyRow = Record<string, unknown> & { id: number };

describe('What the demo API stores', () => {
  let http: HttpClient;
  let backend: DemoBackend;
  let token: string | null = null;
  const seed = createDemoDatabase();
  const withToken: HttpInterceptorFn = (req, next) =>
    next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);

  /** The response's status and body, whether or not it was refused. */
  const send = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: AnyRow }> => {
    try {
      return { status: 200, body: await firstValueFrom(http.request<AnyRow>(method, url, { body })) };
    } catch (error) {
      if (!(error instanceof HttpErrorResponse)) throw error;
      return { status: error.status, body: error.error };
    }
  };
  const signIn = async (email: string) => {
    token = null;
    token = (await send('POST', '/api/auth/login', { email, password: 'demo' })).body['token'] as string;
  };
  const stored = (collection: keyof DemoDatabase, id: number) =>
    (backend['db'][collection] as unknown as AnyRow[]).find((row) => row.id === id)!;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([withToken, demoBackendInterceptor]))] });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(DemoBackend);
    backend.latency = 0;
    await signIn('admin@acme.com');
  });

  afterEach(() => localStorage.clear());

  it('should list every field the seed data uses', () => {
    for (const [collection, fields] of Object.entries(STORED_FIELDS)) {
      const used = new Set((seed[collection as keyof DemoDatabase] as unknown as AnyRow[]).flatMap((row) => Object.keys(row)));
      expect([...used].filter((key) => !fields.includes(key))).withContext(collection).toEqual([]);
    }
  });

  it('should accept every seeded course, project and plan', () => {
    for (const course of seed.courses) expect(courseProblem(course)).withContext(course.title).toBeNull();
    for (const project of seed.projects) expect(projectProblem(project, seed.employees, seed.projects)).withContext(project.name).toBeNull();
    for (const plan of seed['benefit-plans']) expect(planProblem(plan)).withContext(plan.name).toBeNull();
  });

  it('should drop fields a record does not have, on create and on update', async () => {
    const leave = { employeeId: 2, type: 'Other', startDate: daysFromToday(200), endDate: daysFromToday(204), approvedBy: 'Me' };
    const { body: created } = await send('POST', '/time-off-requests', leave);
    expect(Object.keys(stored('time-off-requests', created.id))).not.toContain('approvedBy');

    await send('PATCH', '/courses/1', { title: 'Welcome', owner: 'Me', enrolledCount: 99 });
    expect(stored('courses', 1)['title']).toBe('Welcome');
    expect(Object.keys(stored('courses', 1))).not.toContain('owner');
    expect(Object.keys(stored('courses', 1))).not.toContain('enrolledCount');

    await send('PATCH', '/projects/1', { name: 'Renamed', budget: 1 });
    expect(Object.keys(stored('projects', 1))).not.toContain('budget');
  });

  it('should refuse a comment too long to be one', async () => {
    const leave = { employeeId: 2, type: 'Other', startDate: daysFromToday(200), endDate: daysFromToday(204) };
    expect((await send('POST', '/time-off-requests', { ...leave, comment: 'x'.repeat(MAX_COMMENT_LENGTH + 1) })).status).toBe(422);
    expect((await send('POST', '/time-off-requests', { ...leave, comment: { text: 'hi' } })).status).toBe(422);
    const { status, body } = await send('POST', '/time-off-requests', { ...leave, comment: 'x'.repeat(MAX_COMMENT_LENGTH) });
    expect(status).toBe(200);
    expect((await send('PATCH', `/time-off-requests/${body.id}`, { comment: 'x'.repeat(MAX_COMMENT_LENGTH + 1) })).status).toBe(422);
  });

  it("should refuse a course that would break everyone's training", async () => {
    await signIn('learning@acme.com');
    for (const change of [{ modules: null }, { modules: 5 }, { modules: [''] }, { title: ' ' }, { category: 'Magic' }, { durationHours: '2' }, { mandatory: 'yes' }]) {
      expect((await send('PATCH', '/courses/1', change)).status).withContext(JSON.stringify(change)).toBe(422);
    }
    expect((await send('POST', '/courses', { title: 'No category' })).status).toBe(422);
    expect((await send('GET', '/enrollments')).status).toBe(200);
  });

  it('should refuse a project whose people or sub-projects do not exist', async () => {
    for (const change of [{ employees: null }, { employees: [9999] }, { employees: [2, 2] }, { subProjectIds: [1] }, { subProjectIds: 'all' }, { image: 'https://tracker.example/x.png' }]) {
      expect((await send('PATCH', '/projects/1', change)).status).withContext(JSON.stringify(change)).toBe(422);
    }
    // Removing someone goes through every project's people.
    expect((await send('DELETE', '/employees/18')).status).toBe(200);
  });

  it('should refuse an enrollment for nobody, for no course, or a second one', async () => {
    const own = seed.enrollments.filter((e) => e.employeeId === 1);
    expect((await send('POST', '/enrollments', { courseId: 2, employeeId: 9999 })).status).toBe(400);
    expect((await send('POST', '/enrollments', { courseId: 8, employeeId: 1, dueDate: 'soon' })).status).toBe(422);
    expect((await send('PATCH', `/enrollments/${own[0].id}`, { courseId: 9999 })).status).toBe(400);
    expect((await send('PATCH', `/enrollments/${own[0].id}`, { courseId: own[1].courseId })).status).toBe(409);
    expect((await send('PATCH', `/enrollments/${own[0].id}`, { dueDate: daysFromToday(10) })).status).toBe(200);
  });

  it('should check benefits records when they change, not only when they are added', async () => {
    const [window] = seed['enrollment-windows'];
    expect((await send('PATCH', `/enrollment-windows/${window.id}`, { opensAt: 'soon' })).status).toBe(422);
    expect((await send('PATCH', `/enrollment-windows/${window.id}`, { name: 'Renamed' })).status).toBe(200);
    expect((await send('PATCH', '/benefit-plans/1', { monthly: null })).status).toBe(422);
    expect((await send('PATCH', '/benefit-plans/1', { summary: 'Updated.' })).status).toBe(200);
  });

  it("should take who did a checklist task from whoever ticks it, never from the request", async () => {
    await signIn('recruiter@acme.com');
    const task = seed['journey-tasks'].find((t) => !t.doneAt)!;
    await send('PATCH', `/journey-tasks/${task.id}`, { title: 'Renamed', doneAt: '2020-01-01', doneBy: 'Olivia Bennett' });
    expect(stored('journey-tasks', task.id)['title']).toBe('Renamed');
    expect(stored('journey-tasks', task.id)['doneAt']).toBeUndefined();
    expect(stored('journey-tasks', task.id)['doneBy']).toBeUndefined();
  });

  it("should refuse to remove a pay record the same way whether it is hidden or missing", async () => {
    const pending = seed['salary-changes'].find((c) => c.status === 'Pending' && c.employeeId === 2)!;
    for (const email of ['employee@acme.com', 'recruiter@acme.com']) {
      await signIn(email);
      const hidden = await send('DELETE', `/salary-changes/${pending.id}`);
      const missing = await send('DELETE', '/salary-changes/99999');
      expect(hidden).withContext(email).toEqual(missing);
      expect(hidden.status).toBe(403);
    }
  });
});
