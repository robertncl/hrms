import { AUDIT_LIMIT, FAILED_SIGN_IN_LIMIT, appendAudit, auditValue, describeChange, diffRows, seedAuditLog } from './demo-audit';

const people = [{ id: 2, firstName: 'Liam', lastName: 'Chen' }];

describe('audit entries', () => {
  it('should record what changed, field by field, but never secrets or bookkeeping', () => {
    const before = { id: 1, level: 'Senior', password: 'old', content: 'data:...', updatedAt: 'x', phone: '1' };
    const after = { id: 1, level: 'Lead', password: 'new', content: 'data:,new', updatedAt: 'y', phone: undefined };
    expect(diffRows(before, after)).toEqual([
      { field: 'level', from: 'Senior', to: 'Lead' },
      { field: 'phone', from: '1' },
    ]);
  });

  it('should shorten long values and flatten lists', () => {
    expect(auditValue('x'.repeat(200))!.length).toBe(120);
    expect(auditValue(['a', 'b'])).toBe('a, b');
    expect(auditValue('')).toBeUndefined();
    expect(auditValue(0)).toBe('0');
  });

  it('should describe a change in words, naming the person it is about', () => {
    const request = { id: 4, employeeId: 2, status: 'Pending' };
    expect(describeChange('time-off-requests', 'PATCH', request, { ...request, status: 'Approved' }, people)).toEqual({
      action: 'Updated', entity: 'time-off-requests', entityId: 4, employeeId: 2,
      summary: 'Approved time-off request for Liam Chen', changes: [{ field: 'status', from: 'Pending', to: 'Approved' }],
    });
    expect(describeChange('salary-changes', 'PATCH', { id: 1, employeeId: 2, status: 'Pending' }, { id: 1, employeeId: 2, status: 'Rejected' }, people)!.summary)
      .toBe('Declined salary change for Liam Chen');
    expect(describeChange('employees', 'DELETE', { id: 2, firstName: 'Liam', lastName: 'Chen' }, undefined, people)!.summary).toBe('Removed person Liam Chen');
    expect(describeChange('courses', 'POST', undefined, { id: 9, title: 'Fire safety' }, people)!.summary).toBe('Added course “Fire safety”');
  });

  it("should log where a review got to, not what it says", () => {
    const self = { rating: 4, highlights: 'private words', growth: '', submittedAt: 'x' };
    const entry = describeChange('reviews', 'PATCH', { id: 3, employeeId: 2 }, { id: 3, employeeId: 2, self }, people)!;
    expect(entry.summary).toBe('Submitted the self review in the review for Liam Chen');
    expect(entry.changes).toEqual([{ field: 'stage', from: 'Self review', to: 'Manager review' }]);
    expect(JSON.stringify(entry)).not.toContain('private words');
    expect(describeChange('reviews', 'PATCH', { id: 3, employeeId: 2 }, { id: 3, employeeId: 2, self: { ...self, submittedAt: undefined } }, people)!.summary)
      .toBe('Saved a draft of the review for Liam Chen');
  });

  it('should say when a checklist task is ticked off or unticked', () => {
    const task = { id: 5, employeeId: 2, title: 'Return laptop' };
    expect(describeChange('journey-tasks', 'PATCH', task, { ...task, doneAt: '2026-11-30' }, people)).toEqual(jasmine.objectContaining({
      summary: 'Ticked off checklist task “Return laptop” for Liam Chen',
      changes: [{ field: 'done', from: 'no', to: 'yes' }],
    }));
    expect(describeChange('journey-tasks', 'PATCH', { ...task, doneAt: 'x' }, task, people)!.summary).toBe('Unticked checklist task “Return laptop” for Liam Chen');
  });

  it('should skip an update that changed nothing worth logging', () => {
    expect(describeChange('goals', 'PATCH', { id: 1, employeeId: 2, updatedAt: 'a' }, { id: 1, employeeId: 2, updatedAt: 'b' }, people)).toBeNull();
  });

  it('should keep only the newest entries', () => {
    let log = seedAuditLog();
    expect(log.length).toBeGreaterThan(0);
    for (let i = 0; i < AUDIT_LIMIT + 5; i++) {
      log = appendAudit(log, { at: '', actor: 'x', action: 'Updated', entity: 'goals', summary: String(i) });
    }
    expect(log.length).toBe(AUDIT_LIMIT);
    expect(log.at(-1)!.summary).toBe(String(AUDIT_LIMIT + 4));
    expect(log.at(-1)!.id).toBeGreaterThan(log[0].id);
  });

  it("should not let failed sign-ins push out what people did", () => {
    let log = [{ id: 1, at: '', actor: 'Alex', action: 'Updated' as const, entity: 'employees', summary: 'The one to keep' }] as ReturnType<typeof seedAuditLog>;
    for (let i = 0; i < AUDIT_LIMIT + 50; i++) {
      log = appendAudit(log, { at: '', actor: 'x', action: 'Sign-in failed', entity: 'session', summary: String(i) });
    }
    expect(log.length).toBe(AUDIT_LIMIT);
    expect(log[0].summary).toBe('The one to keep');
    expect(log.at(-1)!.summary).toBe(String(AUDIT_LIMIT + 49));
    // Once full, everything else takes the failed sign-ins' places, down to their share.
    for (let i = 0; i < AUDIT_LIMIT - FAILED_SIGN_IN_LIMIT - 1; i++) {
      log = appendAudit(log, { at: '', actor: 'x', action: 'Updated', entity: 'goals', summary: 'work' });
    }
    expect(log[0].summary).toBe('The one to keep');
    expect(log.filter((e) => e.action === 'Sign-in failed').length).toBe(FAILED_SIGN_IN_LIMIT);
  });
});
