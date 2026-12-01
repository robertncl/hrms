import { canDoTask, ownerLabel } from './journeys';

describe('journey tasks', () => {
  // 1 ← 2 ← 3;  4 on another team
  const employees = [{ id: 1 }, { id: 2, managerId: 1 }, { id: 3, managerId: 2 }, { id: 4 }];
  const task = (owner: 'HR' | 'Manager' | 'Employee') => ({ owner, employeeId: 3 });

  it('should give HR tasks to whoever runs journeys, and them every task', () => {
    expect(canDoTask(task('HR'), { runsJourneys: false, employeeId: 2 }, employees)).toBeFalse();
    for (const owner of ['HR', 'Manager', 'Employee'] as const) {
      expect(canDoTask(task(owner), { runsJourneys: true }, employees)).toBeTrue();
    }
  });

  it("should give a manager's task to anyone above the person", () => {
    expect(canDoTask(task('Manager'), { runsJourneys: false, employeeId: 2 }, employees)).toBeTrue();
    expect(canDoTask(task('Manager'), { runsJourneys: false, employeeId: 1 }, employees)).toBeTrue();
    expect(canDoTask(task('Manager'), { runsJourneys: false, employeeId: 4 }, employees)).toBeFalse();
    expect(canDoTask(task('Manager'), { runsJourneys: false, employeeId: 3 }, employees)).toBeFalse();
  });

  it("should give the person's tasks to them alone", () => {
    expect(canDoTask(task('Employee'), { runsJourneys: false, employeeId: 3 }, employees)).toBeTrue();
    expect(canDoTask(task('Employee'), { runsJourneys: false, employeeId: 2 }, employees)).toBeFalse();
    expect(canDoTask(task('Employee'), { runsJourneys: false }, employees)).toBeFalse();
  });

  it('should label who does a task from the viewer\'s side', () => {
    expect(ownerLabel(task('Employee'), 'Henry', 3)).toBe('You');
    expect(ownerLabel(task('Employee'), 'Henry', 2)).toBe('Henry');
    expect(ownerLabel(task('Manager'), 'Henry', 2)).toBe('Manager');
    expect(ownerLabel(task('HR'), 'Henry')).toBe('HR');
  });
});
