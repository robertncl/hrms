import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Goal, Review, ReviewCycle, ReviewPart } from '../infrastructure/types/performance';

export type GoalDraft = Pick<Goal, 'employeeId' | 'title' | 'dueDate' | 'progress' | 'status'> & { description?: string };
export type ReviewDraft = Pick<ReviewPart, 'rating' | 'highlights' | 'growth'>;
export type CycleDraft = Omit<ReviewCycle, 'id' | 'status' | 'startedAt'>;

/**
 * Goals and reviews. The API returns only what the signed-in person may see:
 * their own, plus the people they review. A review's other side stays hidden
 * until it is submitted (or, for the person, until it is shared).
 */
@Injectable({ providedIn: 'root' })
export class PerformanceService {
  private readonly http = inject(HttpClient);

  getGoals(employeeId?: number) {
    return this.http.get<Goal[]>(employeeId === undefined ? '/goals' : `/goals?employeeId=${employeeId}`);
  }

  addGoal(goal: GoalDraft) {
    return this.http.post<Goal>('/goals', goal);
  }

  updateGoal(id: number, changes: Partial<GoalDraft>) {
    return this.http.patch<Goal>(`/goals/${id}`, changes);
  }

  deleteGoal(id: number) {
    return this.http.delete(`/goals/${id}`);
  }

  getCycles() {
    return this.http.get<ReviewCycle[]>('/review-cycles');
  }

  startCycle(cycle: CycleDraft) {
    return this.http.post<ReviewCycle>('/review-cycles', cycle);
  }

  closeCycle(id: number) {
    return this.http.patch<ReviewCycle>(`/review-cycles/${id}`, { status: 'Closed' });
  }

  getReviews(query: { cycleId?: number; employeeId?: number } = {}) {
    const params = Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join('&');
    return this.http.get<Review[]>(params ? `/reviews?${params}` : '/reviews');
  }

  getReview(id: number) {
    return this.http.get<Review>(`/reviews/${id}`);
  }

  /** Saves the person's own side; `submit` locks it and hands the review to their manager. */
  saveSelf(id: number, self: ReviewDraft, submit = false) {
    return this.http.patch<Review>(`/reviews/${id}`, { self, submit });
  }

  /** Saves the manager's side; `submit` shares the review with the person. */
  saveManager(id: number, manager: ReviewDraft, submit = false) {
    return this.http.patch<Review>(`/reviews/${id}`, { manager, submit });
  }

  acknowledge(id: number) {
    return this.http.patch<Review>(`/reviews/${id}`, { acknowledge: true });
  }
}
