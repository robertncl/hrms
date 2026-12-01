export const GOAL_STATUSES = ['On track', 'At risk', 'Off track', 'Done'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/** Something one person means to achieve by a date. */
export type Goal = {
  id: number;
  employeeId: number;
  title: string;
  description?: string;
  dueDate: string;
  /** 0–100. A goal at 100 is Done. */
  progress: number;
  status: GoalStatus;
  /** Who last changed it, and when. */
  updatedBy?: string;
  updatedAt?: string;
};

/** 1 = below expectations … 5 = outstanding. */
export type Rating = 1 | 2 | 3 | 4 | 5;

export const RATING_LABELS: Record<Rating, string> = {
  1: 'Below expectations',
  2: 'Partly meets',
  3: 'Meets expectations',
  4: 'Exceeds expectations',
  5: 'Outstanding',
};

export const CYCLE_STATUSES = ['Open', 'Closed'] as const;

/** A round of reviews: everyone gets one when it starts, and nothing changes once it closes. */
export type ReviewCycle = {
  id: number;
  name: string;
  periodStart: string;
  periodEnd: string;
  selfReviewDue: string;
  managerReviewDue: string;
  status: (typeof CYCLE_STATUSES)[number];
  startedAt?: string;
};

/** One side of a review. A part without `submittedAt` is a draft only its author sees. */
export type ReviewPart = {
  rating?: Rating;
  /** What went well. */
  highlights: string;
  /** What to work on next. */
  growth: string;
  submittedAt?: string;
  /** Who wrote it (the manager's side can be written by anyone above in the line, or HR). */
  author?: string;
};

export const REVIEW_STAGES = ['Self review', 'Manager review', 'Shared', 'Acknowledged'] as const;
export type ReviewStage = (typeof REVIEW_STAGES)[number];

export type Review = {
  id: number;
  cycleId: number;
  employeeId: number;
  /** Their manager when the cycle started; none for people at the top, whom HR reviews. */
  reviewerId?: number;
  self?: ReviewPart;
  manager?: ReviewPart;
  acknowledgedAt?: string;
  /** Derived by the API from the parts. */
  stage: ReviewStage;
};

/** How a review is changed: one action at a time, so the API can check who may do it. */
export type ReviewUpdate =
  | { self: Omit<ReviewPart, 'submittedAt' | 'author'>; submit?: boolean }
  | { manager: Omit<ReviewPart, 'submittedAt' | 'author'>; submit?: boolean }
  | { acknowledge: true };
