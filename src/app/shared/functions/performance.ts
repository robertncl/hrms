import { GOAL_STATUSES, Goal, GoalStatus, Rating, Review, ReviewCycle, ReviewPart, ReviewStage } from 'src/app/infrastructure/types/performance';
import { isIsoDate } from './dates';

const MAX_TEXT = 2000;

/** Where a review has got to, from what has been submitted. */
export function reviewStage(review: Pick<Review, 'self' | 'manager' | 'acknowledgedAt'>): ReviewStage {
  if (review.acknowledgedAt) return 'Acknowledged';
  if (review.manager?.submittedAt) return 'Shared';
  if (review.self?.submittedAt) return 'Manager review';
  return 'Self review';
}

/** A manager writes their side once the person has, or once the self-review deadline has passed. */
export function managerCanWrite(review: Pick<Review, 'self' | 'manager'>, cycle: Pick<ReviewCycle, 'selfReviewDue' | 'status'>, today: string): boolean {
  return cycle.status === 'Open' && !review.manager?.submittedAt && (!!review.self?.submittedAt || today > cycle.selfReviewDue);
}

export const isRating = (value: unknown): value is Rating =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;

/** Why a review part can't be saved (or submitted, which needs everything), or null. */
export function reviewPartProblem(part: Partial<Record<keyof ReviewPart, unknown>> | undefined, submitting: boolean): string | null {
  if (!part || typeof part !== 'object') return 'Nothing to save.';
  if (part.rating !== undefined && part.rating !== null && !isRating(part.rating)) return 'Choose a rating from 1 to 5.';
  for (const key of ['highlights', 'growth'] as const) {
    if (typeof part[key] !== 'string') return 'Write in the boxes provided.';
    if ((part[key] as string).length > MAX_TEXT) return `Keep each answer under ${MAX_TEXT} characters.`;
  }
  if (submitting) {
    if (!isRating(part.rating)) return 'Choose a rating before you submit.';
    if (!(part.highlights as string).trim()) return 'Say what went well before you submit.';
    if (!(part.growth as string).trim()) return 'Say what to work on next before you submit.';
  }
  return null;
}

/** Status follows progress at the end: 100% is Done, and Done means 100%. */
export function settleGoal<T extends Pick<Goal, 'progress' | 'status'>>(goal: T): T {
  // Exactly 100: anything above is refused by goalProblem, not quietly rounded down.
  if (goal.progress === 100 || goal.status === 'Done') return { ...goal, progress: 100, status: 'Done' as GoalStatus };
  return goal;
}

/** Why a goal can't be saved, or null. */
export function goalProblem(goal: Partial<Record<keyof Goal, unknown>>): string | null {
  if (typeof goal.title !== 'string' || !goal.title.trim()) return 'Give the goal a title.';
  if (goal.title.length > 140) return 'Keep the title under 140 characters.';
  if (goal.description !== undefined && (typeof goal.description !== 'string' || goal.description.length > MAX_TEXT)) {
    return `Keep the description under ${MAX_TEXT} characters.`;
  }
  if (!isIsoDate(goal.dueDate)) return 'Pick a due date.';
  const progress = goal.progress;
  if (typeof progress !== 'number' || !Number.isInteger(progress) || progress < 0 || progress > 100) return 'Progress is a whole number from 0 to 100.';
  if (!GOAL_STATUSES.includes(goal.status as GoalStatus)) return 'Choose a status.';
  return null;
}

/** Why a cycle can't be started, or null. */
export function cycleProblem(cycle: Partial<Record<keyof ReviewCycle, unknown>>): string | null {
  if (typeof cycle.name !== 'string' || !cycle.name.trim() || cycle.name.length > 80) return 'Name the cycle (up to 80 characters).';
  const dates = [cycle.periodStart, cycle.periodEnd, cycle.selfReviewDue, cycle.managerReviewDue];
  if (!dates.every(isIsoDate)) return 'Fill in every date.';
  const [start, end, selfDue, managerDue] = dates as string[];
  if (end < start) return "The period can't end before it starts.";
  if (managerDue < selfDue) return 'Manager reviews are due after self reviews.';
  return null;
}

/** How many reviews landed on each rating, 1 to 5. */
export function ratingDistribution(reviews: Review[]): { rating: Rating; count: number }[] {
  return ([1, 2, 3, 4, 5] as Rating[]).map((rating) => ({
    rating,
    count: reviews.filter((r) => r.manager?.submittedAt && r.manager.rating === rating).length,
  }));
}

/** "3 goals · 1 at risk". */
export function goalSummary(goals: Goal[]): string {
  if (!goals.length) return 'No goals yet';
  const atRisk = goals.filter((g) => g.status === 'At risk' || g.status === 'Off track').length;
  const done = goals.filter((g) => g.status === 'Done').length;
  const parts = [`${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}`];
  if (done) parts.push(`${done} done`);
  if (atRisk) parts.push(`${atRisk} at risk`);
  return parts.join(' · ');
}
