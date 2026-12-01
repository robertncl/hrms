import { JourneyTask } from 'src/app/infrastructure/types/journey';
import { ONBOARDING_TEMPLATE, isOverdue, journeyDateLabel, journeyProblem, journeyProgress, offsetDate, phaseOf, taskProblem, tasksFor } from './journeys';

const task = (id: number, dueDate: string, doneAt?: string): JourneyTask =>
  ({ id, journeyId: 1, employeeId: 2, title: `Task ${id}`, owner: 'HR', dueDate, ...(doneAt ? { doneAt } : {}) });

describe('journeys', () => {
  it('should lay out a checklist from the template, due relative to the day', () => {
    const tasks = tasksFor({ id: 7, employeeId: 2, kind: 'Onboarding', date: '2027-03-01' });
    expect(tasks.length).toBe(ONBOARDING_TEMPLATE.length);
    expect(tasks[0]).toEqual({ journeyId: 7, employeeId: 2, title: 'Send the contract and welcome pack', owner: 'HR', dueDate: '2027-02-15' });
    expect(tasks.at(-1)!.dueDate).toBe('2027-05-30');
    expect(tasksFor({ id: 8, employeeId: 2, kind: 'Offboarding', date: '2027-03-01' })[0].dueDate).toBe('2027-02-08');
  });

  it('should add and subtract days across months', () => {
    expect(offsetDate('2027-03-01', -1)).toBe('2027-02-28');
    expect(offsetDate('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('should group tasks into phases', () => {
    expect(phaseOf('Onboarding', '2027-03-01', '2027-02-28')).toBe('Before day one');
    expect(phaseOf('Onboarding', '2027-03-01', '2027-03-08')).toBe('First week');
    expect(phaseOf('Onboarding', '2027-03-01', '2027-03-09')).toBe('First months');
    expect(phaseOf('Offboarding', '2027-03-01', '2027-02-28')).toBe('Notice period');
    expect(phaseOf('Offboarding', '2027-03-01', '2027-03-01')).toBe('Last day');
    expect(phaseOf('Offboarding', '2027-03-01', '2027-03-08')).toBe('After leaving');
  });

  it('should count progress and find the next open task', () => {
    const tasks = [task(1, '2027-01-03', '2027-01-02'), task(2, '2027-01-05'), task(3, '2027-01-04')];
    expect(journeyProgress(tasks)).toEqual({ done: 1, total: 3, percent: 33, next: tasks[2] });
    expect(journeyProgress([]).percent).toBe(0);
  });

  it('should call an open task past its due date overdue', () => {
    expect(isOverdue(task(1, '2027-01-03'), '2027-01-04')).toBeTrue();
    expect(isOverdue(task(1, '2027-01-03'), '2027-01-03')).toBeFalse();
    expect(isOverdue(task(1, '2027-01-03', '2027-01-05'), '2027-01-09')).toBeFalse();
  });

  it('should label the day from today', () => {
    expect(journeyDateLabel({ kind: 'Onboarding', date: '2027-03-01' }, '2027-02-01')).toBe('Starts 1 Mar 2027');
    expect(journeyDateLabel({ kind: 'Onboarding', date: '2027-03-01' }, '2027-03-02')).toBe('Started 1 Mar 2027');
    expect(journeyDateLabel({ kind: 'Offboarding', date: '2027-03-01' }, '2027-03-01')).toBe('Leaves today, 1 Mar 2027');
    expect(journeyDateLabel({ kind: 'Offboarding', date: '2027-03-01' }, '2027-03-05')).toBe('Left 1 Mar 2027');
  });

  it('should check journeys and tasks', () => {
    expect(journeyProblem({ kind: 'Onboarding', date: '2027-03-01' })).toBeNull();
    expect(journeyProblem({ kind: 'Transfer', date: '2027-03-01' })).toBe('Choose onboarding or offboarding.');
    expect(journeyProblem({ kind: 'Onboarding', date: '' })).toBe('Pick their first day.');
    expect(journeyProblem({ kind: 'Offboarding', date: 'x' })).toBe('Pick their last day.');
    expect(taskProblem({ title: 'Book a desk', owner: 'HR', dueDate: '2027-03-01' })).toBeNull();
    expect(taskProblem({ title: ' ', owner: 'HR', dueDate: '2027-03-01' })).toBe('Describe the task (up to 140 characters).');
    expect(taskProblem({ title: 'x', owner: 'IT', dueDate: '2027-03-01' })).toBe('Choose who does it.');
    expect(taskProblem({ title: 'x', owner: 'HR', dueDate: '' })).toBe('Pick a due date.');
  });
});
