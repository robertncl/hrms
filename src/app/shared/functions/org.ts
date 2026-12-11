import { Employee } from 'src/app/infrastructure/types/employee';

type Reporting = Pick<Employee, 'id' | 'managerId'>;

/** Everyone below `managerId` in the reporting line: direct reports and theirs, all the way down. */
export function reportingLine(employees: Reporting[], managerId: number): Set<number> {
  const reports = new Map<number, number[]>();
  for (const { id, managerId: manager } of employees) {
    if (manager == null) continue;
    const list = reports.get(manager);
    if (list) list.push(id);
    else reports.set(manager, [id]);
  }
  const line = new Set<number>();
  const queue = [...(reports.get(managerId) ?? [])];
  while (queue.length) {
    const id = queue.pop()!;
    // The seen-check also stops a reporting loop (A → B → A) from spinning forever.
    if (id === managerId || line.has(id)) continue;
    line.add(id);
    queue.push(...(reports.get(id) ?? []));
  }
  return line;
}

/** Who is acting: org-wide roles reach everyone, the rest only their own reporting line. */
export type Viewer = { orgWide: boolean; employeeId?: number };

/**
 * The people a viewer may act on (approve leave for, edit, assign training to).
 * `null` means everyone. A person is never in their own scope: nobody approves
 * their own leave.
 */
export function scopeOf(employees: Reporting[], viewer: Viewer): Set<number> | null {
  if (viewer.orgWide) return null;
  return viewer.employeeId === undefined ? new Set() : reportingLine(employees, viewer.employeeId);
}

export function inScope(scope: Set<number> | null, employeeId: number): boolean {
  return scope === null || scope.has(employeeId);
}

/** One person in the org chart, with everyone who reports to them. */
export type OrgNode<T extends Reporting = Employee> = {
  employee: T;
  reports: OrgNode<T>[];
  /** Everyone below them, at any depth. */
  teamSize: number;
};

/**
 * The reporting lines as a forest: one tree per person at the top (nobody
 * above them, or a manager who has since left). A reporting loop is broken
 * where it is found, so everyone appears exactly once.
 */
export function orgTree<T extends Reporting>(employees: T[], sortKey: (e: T) => string = (e) => String(e.id)): OrgNode<T>[] {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const children = new Map<number, T[]>();
  for (const e of employees) {
    if (e.managerId != null && byId.has(e.managerId) && e.managerId !== e.id) {
      const list = children.get(e.managerId);
      if (list) list.push(e);
      else children.set(e.managerId, [e]);
    }
  }
  const placed = new Set<number>();
  const build = (employee: T): OrgNode<T> => {
    placed.add(employee.id);
    const reports = (children.get(employee.id) ?? [])
      .filter((r) => !placed.has(r.id))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
      .map(build);
    return { employee, reports, teamSize: reports.reduce((sum, r) => sum + 1 + r.teamSize, 0) };
  };
  const roots = employees
    .filter((e) => e.managerId == null || !byId.has(e.managerId) || e.managerId === e.id)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
    .map(build);
  // Anyone left is in a loop with no way in from the top: start a tree at each.
  for (const e of [...employees].sort((a, b) => sortKey(a).localeCompare(sortKey(b)))) {
    if (!placed.has(e.id)) roots.push(build(e));
  }
  return roots;
}

/** The managers above `employeeId`, nearest first. Stops at a loop. */
export function managersOf(employees: Reporting[], employeeId: number): number[] {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const chain: number[] = [];
  let next = byId.get(employeeId)?.managerId;
  while (next != null && byId.has(next) && !chain.includes(next) && next !== employeeId) {
    chain.push(next);
    next = byId.get(next)?.managerId;
  }
  return chain;
}
