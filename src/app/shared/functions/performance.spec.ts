import { GoalStatus, Review } from 'src/app/infrastructure/types/performance';
import { cycleProblem, goalProblem, goalSummary, managerCanWrite, ratingDistribution, reviewPartProblem, reviewStage, settleGoal } from './performance';

const part = (submitted = true) => ({ rating: 4 as const, highlights: 'a', growth: 'b', ...(submitted ? { submittedAt: '2026-11-01' } : {}) });

describe('performance', () => {
  it('should work out the stage from what has been submitted', () => {
    expect(reviewStage({})).toBe('Self review');
    expect(reviewStage({ self: part(false) })).toBe('Self review');
    expect(reviewStage({ self: part() })).toBe('Manager review');
    expect(reviewStage({ self: part(), manager: part(false) })).toBe('Manager review');
    expect(reviewStage({ self: part(), manager: part() })).toBe('Shared');
    expect(reviewStage({ self: part(), manager: part(), acknowledgedAt: '2026-11-02' })).toBe('Acknowledged');
  });

  it("should open the manager's side once the self review is in, or once it is due", () => {
    const open = { status: 'Open' as const, selfReviewDue: '2026-12-07' };
    expect(managerCanWrite({}, open, '2026-12-01')).toBeFalse();
    expect(managerCanWrite({ self: part() }, open, '2026-12-01')).toBeTrue();
    expect(managerCanWrite({}, open, '2026-12-08')).toBeTrue();
    expect(managerCanWrite({ self: part(), manager: part() }, open, '2026-12-01')).toBeFalse();
    expect(managerCanWrite({ self: part() }, { ...open, status: 'Closed' }, '2026-12-01')).toBeFalse();
  });

  describe('checking a review part', () => {
    it('should let a draft be partial, and ask for everything on submit', () => {
      expect(reviewPartProblem({ highlights: 'Shipped it', growth: '' }, false)).toBeNull();
      expect(reviewPartProblem({ highlights: 'Shipped it', growth: '' }, true)).toBe('Choose a rating before you submit.');
      expect(reviewPartProblem({ rating: 3, highlights: ' ', growth: 'x' }, true)).toBe('Say what went well before you submit.');
      expect(reviewPartProblem({ rating: 3, highlights: 'x', growth: '' }, true)).toBe('Say what to work on next before you submit.');
      expect(reviewPartProblem({ rating: 3, highlights: 'x', growth: 'y' }, true)).toBeNull();
    });

    it('should refuse what makes no sense', () => {
      expect(reviewPartProblem(undefined, false)).toBe('Nothing to save.');
      expect(reviewPartProblem({ rating: 6, highlights: '', growth: '' }, false)).toBe('Choose a rating from 1 to 5.');
      expect(reviewPartProblem({ rating: 2.5, highlights: '', growth: '' }, false)).toBe('Choose a rating from 1 to 5.');
      expect(reviewPartProblem({ highlights: 5, growth: '' }, false)).toBe('Write in the boxes provided.');
      expect(reviewPartProblem({ highlights: 'x'.repeat(2001), growth: '' }, false)).toBe('Keep each answer under 2000 characters.');
    });
  });

  describe('goals', () => {
    const goal = { title: 'Ship it', dueDate: '2027-01-31', progress: 40, status: 'On track' };

    it('should mark a goal done at 100%, and a done goal at 100%', () => {
      const settle = (progress: number, status: GoalStatus) => settleGoal({ progress, status });
      expect(settle(100, 'At risk')).toEqual({ progress: 100, status: 'Done' });
      expect(settle(30, 'Done')).toEqual({ progress: 100, status: 'Done' });
      expect(settle(30, 'At risk')).toEqual({ progress: 30, status: 'At risk' });
    });

    it('should check a goal', () => {
      expect(goalProblem(goal)).toBeNull();
      expect(goalProblem({ ...goal, title: ' ' })).toBe('Give the goal a title.');
      expect(goalProblem({ ...goal, title: 'x'.repeat(141) })).toBe('Keep the title under 140 characters.');
      expect(goalProblem({ ...goal, dueDate: 'soon' })).toBe('Pick a due date.');
      expect(goalProblem({ ...goal, progress: 101 })).toBe('Progress is a whole number from 0 to 100.');
      expect(goalProblem({ ...goal, status: 'Stalled' })).toBe('Choose a status.');
    });

    it('should summarise goals', () => {
      expect(goalSummary([])).toBe('No goals yet');
      const g = (status: 'On track' | 'At risk' | 'Off track' | 'Done') => ({ ...goal, id: 1, employeeId: 1, status } as const);
      expect(goalSummary([g('On track'), g('Done'), g('At risk'), g('Off track')])).toBe('4 goals · 1 done · 2 at risk');
      expect(goalSummary([g('On track')])).toBe('1 goal');
    });
  });

  it('should check a cycle', () => {
    const cycle = { name: 'Year-end', periodStart: '2026-01-01', periodEnd: '2026-12-31', selfReviewDue: '2026-12-07', managerReviewDue: '2026-12-21' };
    expect(cycleProblem(cycle)).toBeNull();
    expect(cycleProblem({ ...cycle, name: '' })).toBe('Name the cycle (up to 80 characters).');
    expect(cycleProblem({ ...cycle, periodEnd: '2025-12-31' })).toBe("The period can't end before it starts.");
    expect(cycleProblem({ ...cycle, managerReviewDue: '2026-12-01' })).toBe('Manager reviews are due after self reviews.');
    expect(cycleProblem({ ...cycle, selfReviewDue: '' })).toBe('Fill in every date.');
  });

  it('should count shared ratings only', () => {
    const review = (rating: 1 | 2 | 3 | 4 | 5, shared: boolean): Review =>
      ({ id: 1, cycleId: 1, employeeId: 1, stage: 'Shared', manager: { rating, highlights: '', growth: '', ...(shared ? { submittedAt: 'x' } : {}) } });
    expect(ratingDistribution([review(3, true), review(3, true), review(5, true), review(4, false)]).map((d) => d.count)).toEqual([0, 0, 2, 0, 1]);
  });
});
