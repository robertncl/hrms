import { OrgNode, inScope, managersOf, orgTree, reportingLine, scopeOf } from './org';

describe('org', () => {
  // 1 ← 2, 3;  3 ← 4;  5 has no manager;  6 ← 5
  const employees = [
    { id: 1 },
    { id: 2, managerId: 1 },
    { id: 3, managerId: 1 },
    { id: 4, managerId: 3 },
    { id: 5, managerId: null },
    { id: 6, managerId: 5 },
  ];

  it('should collect direct and indirect reports', () => {
    expect([...reportingLine(employees, 1)].sort()).toEqual([2, 3, 4]);
    expect([...reportingLine(employees, 3)]).toEqual([4]);
    expect(reportingLine(employees, 4).size).toBe(0);
  });

  it('should survive a reporting loop without including the manager', () => {
    const loop = [{ id: 1, managerId: 2 }, { id: 2, managerId: 1 }, { id: 3, managerId: 2 }];
    expect([...reportingLine(loop, 1)].sort()).toEqual([2, 3]);
  });

  it('should give org-wide viewers everyone and others only their line', () => {
    expect(scopeOf(employees, { orgWide: true })).toBeNull();
    expect([...scopeOf(employees, { orgWide: false, employeeId: 5 })!]).toEqual([6]);
    expect(scopeOf(employees, { orgWide: false })!.size).toBe(0);
  });

  it('should never put a person in their own scope', () => {
    const scope = scopeOf(employees, { orgWide: false, employeeId: 1 });
    expect(inScope(scope, 1)).toBeFalse();
    expect(inScope(scope, 4)).toBeTrue();
    expect(inScope(null, 1)).toBeTrue();
  });

  describe('org chart', () => {
    const shape = (nodes: OrgNode<{ id: number; managerId?: number | null }>[]): unknown =>
      nodes.map((n) => (n.reports.length ? { [n.employee.id]: shape(n.reports) } : n.employee.id));

    it('should build one tree per person at the top', () => {
      expect(shape(orgTree(employees))).toEqual([{ 1: [2, { 3: [4] }] }, { 5: [6] }]);
    });

    it('should count everyone below each person', () => {
      const [olivia] = orgTree(employees);
      expect(olivia.teamSize).toBe(3);
      expect(olivia.reports[1].teamSize).toBe(1);
      expect(olivia.reports[0].teamSize).toBe(0);
    });

    it('should put someone whose manager has left at the top', () => {
      expect(shape(orgTree([{ id: 7, managerId: 99 }, { id: 8, managerId: 7 }]))).toEqual([{ 7: [8] }]);
    });

    it('should place everyone exactly once, even in a reporting loop', () => {
      const looped = [{ id: 1, managerId: 2 }, { id: 2, managerId: 1 }, { id: 3, managerId: 3 }];
      const ids: number[] = [];
      const walk = (nodes: OrgNode<{ id: number }>[]) => nodes.forEach((n) => { ids.push(n.employee.id); walk(n.reports); });
      walk(orgTree(looped));
      expect(ids.sort()).toEqual([1, 2, 3]);
    });

    it('should sort reports by the given key', () => {
      const named = [{ id: 1, name: 'Zoe' }, { id: 2, name: 'Bea', managerId: 1 }, { id: 3, name: 'Al', managerId: 1 }];
      expect(orgTree(named, (e) => e.name)[0].reports.map((r) => r.employee.name)).toEqual(['Al', 'Bea']);
    });

    it('should list the managers above someone, nearest first', () => {
      expect(managersOf(employees, 4)).toEqual([3, 1]);
      expect(managersOf(employees, 1)).toEqual([]);
      expect(managersOf([{ id: 1, managerId: 2 }, { id: 2, managerId: 1 }], 1)).toEqual([2]);
    });
  });
});
