import { employeeProblem } from './employees';

describe('employeeProblem', () => {
  // 1 leads 2, who leads 3.
  const people = [{ id: 1 }, { id: 2, managerId: 1 }, { id: 3, managerId: 2 }];
  const person = { id: 3, firstName: 'Ada', lastName: 'Lovelace', email: 'ada@acme.com', position: 'Developer', level: 'Senior', managerId: 2 };

  it('should accept a full record, with optional details left out or cleared', () => {
    expect(employeeProblem(person, people)).toBeNull();
    expect(employeeProblem({ ...person, managerId: null, phone: '', department: '', startDate: '' }, people)).toBeNull();
    expect(employeeProblem({ ...person, phone: '+44 20 7946 0123', department: 'Design', location: 'Remote', startDate: '2026-02-28' }, people)).toBeNull();
  });

  it('should refuse values of the wrong kind', () => {
    const bad: Record<string, unknown>[] = [
      { firstName: ' ' }, { lastName: { toString: 'x' } }, { firstName: 'x'.repeat(81) }, { email: 'nope' }, { position: 'CEO' }, { level: 7 },
      { department: 'Sales' }, { location: 'Mars' }, { startDate: '2026-02-30' }, { phone: 'call me' }, { personalEmail: 'a b@c' }, { jobTitle: 5 },
    ];
    for (const change of bad) expect(employeeProblem({ ...person, ...change }, people)).withContext(JSON.stringify(change)).not.toBeNull();
  });

  it('should refuse a manager who is missing, is them, or reports to them', () => {
    expect(employeeProblem({ ...person, managerId: 99 }, people)).toContain('in People');
    expect(employeeProblem({ ...person, managerId: 3 }, people)).toContain('themselves');
    expect(employeeProblem({ ...person, id: 1, managerId: 3 }, people)).toContain('reports to them');
  });

  it('should check only what changed on an update', () => {
    const old = { ...person, email: '', managerId: 99 };
    expect(employeeProblem({ ...old, level: 'Lead' }, people, old)).toBeNull();
    expect(employeeProblem({ ...old, level: 'Boss' }, people, old)).not.toBeNull();
  });
});
