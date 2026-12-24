import { Journey, JourneyKind, JourneyTask, TaskOwner, TaskTemplate } from 'src/app/infrastructure/types/journey';
import { EmploymentType } from 'src/app/infrastructure/types/hiring';
import { isIsoDate, parseIso, toIsoDate } from './dates';

/** What every joiner goes through, from a fortnight before their first day to the end of probation. */
export const ONBOARDING_TEMPLATE: TaskTemplate[] = [
  { title: 'Send the contract and welcome pack', owner: 'HR', offset: -14 },
  { title: 'Order a laptop and set up accounts', owner: 'HR', offset: -7 },
  { title: 'Pick an onboarding buddy', owner: 'Manager', offset: -5 },
  { title: 'Plan the first week', owner: 'Manager', offset: -3 },
  { title: 'Fill in personal and bank details', owner: 'Employee', offset: -3 },
  { title: 'Welcome session and security briefing', owner: 'HR', offset: 0 },
  { title: 'Introduce them to the team', owner: 'Manager', offset: 0 },
  { title: 'Set up laptop and accounts', owner: 'Employee', offset: 1 },
  { title: 'Agree first goals', owner: 'Manager', offset: 7 },
  { title: 'Finish mandatory training', owner: 'Employee', offset: 30 },
  { title: '30-day check-in', owner: 'Manager', offset: 30 },
  { title: '90-day review and end of probation', owner: 'Manager', offset: 90 },
];

/** What every leaver goes through, from confirming notice to after their last day. */
export const OFFBOARDING_TEMPLATE: TaskTemplate[] = [
  { title: 'Confirm the last day in writing', owner: 'HR', offset: -21 },
  { title: 'Plan the handover', owner: 'Manager', offset: -14 },
  { title: 'Tell the team and clients', owner: 'Manager', offset: -10 },
  { title: 'Hand over work and documents', owner: 'Employee', offset: -3 },
  { title: 'Exit interview', owner: 'HR', offset: -2 },
  { title: 'Return laptop and badge', owner: 'Employee', offset: 0 },
  { title: 'Revoke access and accounts', owner: 'HR', offset: 0 },
  { title: 'Final pay and untaken leave', owner: 'HR', offset: 7 },
];

/** Contract staff: ready to work on day one, with no probation, goals or benefits. */
export const CONTRACT_ONBOARDING_TEMPLATE: TaskTemplate[] = [
  { title: 'Raise the purchase order', owner: 'HR', offset: -10 },
  { title: 'Order equipment and set up time-limited accounts', owner: 'HR', offset: -5 },
  { title: 'Agree the scope of work and what gets delivered', owner: 'Manager', offset: -3 },
  { title: 'Security and confidentiality briefing', owner: 'HR', offset: 0 },
  { title: 'Introduce them to the team', owner: 'Manager', offset: 0 },
  { title: 'Set up accounts and timesheets', owner: 'Employee', offset: 1 },
  { title: 'Approve the first timesheet', owner: 'Manager', offset: 7 },
  { title: 'Finish mandatory training', owner: 'Employee', offset: 14 },
  { title: 'Check delivery against the scope', owner: 'Manager', offset: 30 },
];

export const CONTRACT_OFFBOARDING_TEMPLATE: TaskTemplate[] = [
  { title: 'Confirm the end date with them and their agency', owner: 'HR', offset: -14 },
  { title: 'Plan the handover', owner: 'Manager', offset: -10 },
  { title: 'Hand over work and documents', owner: 'Employee', offset: -3 },
  { title: 'Return equipment and badge', owner: 'Employee', offset: 0 },
  { title: 'Revoke access and accounts', owner: 'HR', offset: 0 },
  { title: 'Approve the final timesheet', owner: 'Manager', offset: 2 },
  { title: 'Settle the final invoice and close the purchase order', owner: 'HR', offset: 14 },
];

export function templateFor(kind: JourneyKind, employmentType: EmploymentType = 'Permanent'): TaskTemplate[] {
  if (employmentType === 'Contract') return kind === 'Onboarding' ? CONTRACT_ONBOARDING_TEMPLATE : CONTRACT_OFFBOARDING_TEMPLATE;
  return kind === 'Onboarding' ? ONBOARDING_TEMPLATE : OFFBOARDING_TEMPLATE;
}

export function offsetDate(date: string, days: number): string {
  const d = parseIso(date);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

/** The tasks a new journey starts with. */
export function tasksFor(journey: Pick<Journey, 'id' | 'employeeId' | 'kind' | 'date'>, employmentType?: EmploymentType): Omit<JourneyTask, 'id'>[] {
  return templateFor(journey.kind, employmentType).map((t) => ({
    journeyId: journey.id,
    employeeId: journey.employeeId,
    title: t.title,
    owner: t.owner,
    dueDate: offsetDate(journey.date, t.offset),
  }));
}

/** Which part of the journey a task belongs to, for grouping. */
export function phaseOf(kind: JourneyKind, journeyDate: string, dueDate: string): string {
  if (kind === 'Onboarding') {
    if (dueDate < journeyDate) return 'Before day one';
    if (dueDate <= offsetDate(journeyDate, 7)) return 'First week';
    return 'First months';
  }
  if (dueDate < journeyDate) return 'Notice period';
  if (dueDate === journeyDate) return 'Last day';
  return 'After leaving';
}

export const PHASES: Record<JourneyKind, string[]> = {
  Onboarding: ['Before day one', 'First week', 'First months'],
  Offboarding: ['Notice period', 'Last day', 'After leaving'],
};

export function isOverdue(task: Pick<JourneyTask, 'doneAt' | 'dueDate'>, today: string): boolean {
  return !task.doneAt && task.dueDate < today;
}

/** Done and total, and the next open task by due date. */
export function journeyProgress(tasks: JourneyTask[]) {
  const done = tasks.filter((t) => t.doneAt).length;
  const next = tasks.filter((t) => !t.doneAt).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return { done, total: tasks.length, percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0, next };
}

/** Why a journey can't be started, or null. */
export function journeyProblem(journey: Partial<Record<keyof Journey, unknown>>): string | null {
  if (journey.kind !== 'Onboarding' && journey.kind !== 'Offboarding') return 'Choose onboarding or offboarding.';
  if (!isIsoDate(journey.date)) return journey.kind === 'Onboarding' ? 'Pick their first day.' : 'Pick their last day.';
  return null;
}

/** Why a task can't be saved, or null. */
export function taskProblem(task: Partial<Record<keyof JourneyTask, unknown>>): string | null {
  if (typeof task.title !== 'string' || !task.title.trim() || task.title.length > 140) return 'Describe the task (up to 140 characters).';
  if (!['HR', 'Manager', 'Employee'].includes(task.owner as TaskOwner)) return 'Choose who does it.';
  if (!isIsoDate(task.dueDate)) return 'Pick a due date.';
  return null;
}

/** "Starts 2 Dec" / "Started 6 Oct" / "Leaves 15 Dec" / "Left 1 Nov". */
export function journeyDateLabel(journey: Pick<Journey, 'kind' | 'date'>, today: string): string {
  const day = parseIso(journey.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const past = journey.date < today;
  if (journey.kind === 'Onboarding') return `${past ? 'Started' : journey.date === today ? 'Starts today,' : 'Starts'} ${day}`;
  return `${past ? 'Left' : journey.date === today ? 'Leaves today,' : 'Leaves'} ${day}`;
}
