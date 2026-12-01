export const JOURNEY_KINDS = ['Onboarding', 'Offboarding'] as const;
export type JourneyKind = (typeof JOURNEY_KINDS)[number];

/** Who a task falls to. Manager means anyone above the person in their reporting line. */
export const TASK_OWNERS = ['HR', 'Manager', 'Employee'] as const;
export type TaskOwner = (typeof TASK_OWNERS)[number];

/**
 * A joiner's or leaver's checklist. `date` is the first day (onboarding) or
 * the last day (offboarding); tasks are due relative to it.
 */
export type Journey = {
  id: number;
  employeeId: number;
  kind: JourneyKind;
  date: string;
  status: 'Active' | 'Completed' | 'Cancelled';
  startedBy?: string;
  startedAt?: string;
};

export type JourneyTask = {
  id: number;
  journeyId: number;
  /** Copied from the journey, so who may see and tick it is checked without a lookup. */
  employeeId: number;
  title: string;
  owner: TaskOwner;
  dueDate: string;
  doneAt?: string;
  doneBy?: string;
};

/** A task in a template, due `offset` days from the journey's date. */
export type TaskTemplate = { title: string; owner: TaskOwner; offset: number };
