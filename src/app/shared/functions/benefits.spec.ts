import { BenefitElection, BenefitPlan, EnrollmentWindow } from 'src/app/infrastructure/types/benefits';
import { changeWindow, coveragesOf, dependantProblem, electionProblem, electionsFor, monthlyCost, totalMonthly, windowProblem } from './benefits';

const dental: BenefitPlan = {
  id: 3, category: 'Dental', name: 'Dental', provider: 'x', summary: '',
  monthly: { GBP: { 'Just me': { employee: 9, employer: 0 }, 'Me and partner': { employee: 18, employer: 0 }, Family: { employee: 26, employer: 0 } } },
};
const pension: BenefitPlan = { id: 7, category: 'Pension', name: 'Pension', provider: 'x', summary: '', pension: { minPercent: 3, maxPercent: 10, employerMatchUpTo: 5 } };
const window: EnrollmentWindow = { id: 2, name: '2027 open enrollment', opensAt: '2026-12-01', closesAt: '2026-12-16', effectiveFrom: '2027-01-01' };
const partner = { name: 'Alex', relationship: 'Partner' as const, dateOfBirth: '1990-01-01' };
const child = { name: 'Ruby', relationship: 'Child' as const, dateOfBirth: '2015-01-01' };
const today = '2026-12-07';

describe('benefits', () => {
  describe('when someone can choose', () => {
    it('should open for everyone during an enrollment window, from its start date', () => {
      expect(changeWindow({ id: 1, startDate: '2020-01-01' }, [window], [], today))
        .toEqual({ open: true, reason: '2027 open enrollment', until: '2026-12-16', effectiveFrom: '2027-01-01' });
    });

    it('should open for a new joiner for 30 days, from the next month', () => {
      expect(changeWindow({ id: 1, startDate: '2027-02-10' }, [], [], '2027-03-12'))
        .toEqual({ open: true, reason: 'New joiner', until: '2027-03-12', effectiveFrom: '2027-04-01' });
      expect(changeWindow({ id: 1, startDate: '2027-02-10' }, [], [], '2027-03-13').open).toBeFalse();
    });

    it('should open after a life event until the day HR set', () => {
      const special = { id: 1, employeeId: 1, reason: 'New baby or adoption' as const, until: '2027-03-31', grantedBy: 'HR', grantedAt: '2027-03-01' };
      expect(changeWindow({ id: 1, startDate: '2020-01-01' }, [], [special], '2027-03-20'))
        .toEqual({ open: true, reason: 'New baby or adoption', until: '2027-03-31', effectiveFrom: '2027-04-01' });
      expect(changeWindow({ id: 2, startDate: '2020-01-01' }, [], [special], '2027-03-20').open).toBeFalse();
    });

    it('should say when the next window opens when closed', () => {
      expect(changeWindow({ id: 1, startDate: '2020-01-01' }, [window], [], '2026-11-01')).toEqual({ open: false, nextOpens: '2026-12-01' });
    });
  });

  it("should give each category's choice in force, and the one coming next", () => {
    const e = (id: number, category: BenefitElection['category'], effectiveFrom: string, planId?: number): BenefitElection =>
      ({ id, employeeId: 1, category, effectiveFrom, submittedAt: effectiveFrom, reason: 'x', ...(planId ? { planId } : {}) });
    const rows = electionsFor([e(1, 'Dental', '2026-01-01', 3), e(2, 'Dental', '2027-01-01'), e(3, 'Pension', '2025-01-01', 7), e(4, 'Pension', '2026-06-01', 7)], 1, today);
    const dentalRow = rows.find((r) => r.category === 'Dental')!;
    expect(dentalRow.current!.id).toBe(1);
    expect(dentalRow.upcoming!.id).toBe(2);
    expect(rows.find((r) => r.category === 'Pension')!.current!.id).toBe(4);
    expect(rows.find((r) => r.category === 'Vision')).toEqual({ category: 'Vision', current: undefined, upcoming: undefined });
  });

  it('should price plans per coverage, and pensions as a share of salary with the match capped', () => {
    expect(coveragesOf(dental, 'GBP')).toEqual(['Just me', 'Me and partner', 'Family']);
    expect(coveragesOf(dental, 'EUR')).toEqual([]);
    expect(coveragesOf(pension, 'GBP')).toEqual(['Just me']);
    expect(monthlyCost(dental, { coverage: 'Family' }, 'GBP', undefined)).toEqual({ employee: 26, employer: 0 });
    expect(monthlyCost(pension, { pensionPercent: 4 }, 'GBP', 60_000)).toEqual({ employee: 200, employer: 200 });
    expect(monthlyCost(pension, { pensionPercent: 8 }, 'GBP', 60_000)).toEqual({ employee: 400, employer: 250 });
    expect(monthlyCost(undefined, {}, 'GBP', 60_000)).toEqual({ employee: 0, employer: 0 });
    expect(totalMonthly([{ employee: 1, employer: 2 }, { employee: 3, employer: 4 }])).toEqual({ employee: 4, employer: 6 });
  });

  describe('checking a choice', () => {
    const choose = (extra: Partial<BenefitElection>) => electionProblem({ category: 'Dental', planId: 3, coverage: 'Just me', ...extra }, extra.planId === undefined && 'planId' in extra ? undefined : dental, 'GBP', today);

    it('should accept coverage with exactly the dependants it needs', () => {
      expect(choose({})).toBeNull();
      expect(choose({ coverage: 'Me and partner', dependants: [partner] })).toBeNull();
      expect(choose({ coverage: 'Family', dependants: [partner, child, { ...child, name: 'Theo' }] })).toBeNull();
    });

    it('should say what is missing or extra', () => {
      expect(choose({ coverage: 'Me and partner' })).toBe("“Me and partner” needs your partner's details.");
      expect(choose({ coverage: 'Family', dependants: [partner] })).toBe("“Family” needs at least one child's details.");
      expect(choose({ dependants: [partner] })).toBe("“Just me” doesn't cover a partner.");
      expect(choose({ coverage: 'Me and partner', dependants: [partner, { ...partner, name: 'Second' }] })).toBe('Only one partner can be covered.');
      expect(choose({ coverage: 'Me and children' })).toBe("Dental isn't offered for “Me and children”.");
      expect(electionProblem({ category: 'Dental', planId: 7, coverage: 'Just me' }, pension, 'GBP', today)).toBe("That isn't a dental plan.");
    });

    it('should handle opting out and pensions', () => {
      expect(electionProblem({ category: 'Dental' }, undefined, 'GBP', today)).toBeNull();
      expect(electionProblem({ category: 'Dental', coverage: 'Family' }, undefined, 'GBP', today)).toBe('Opting out has no coverage, dependants or contribution.');
      expect(electionProblem({ category: 'Pension', planId: 7, pensionPercent: 5 }, pension, 'GBP', today)).toBeNull();
      expect(electionProblem({ category: 'Pension', planId: 7, pensionPercent: 11 }, pension, 'GBP', today)).toBe('Choose a contribution from 3% to 10%.');
      expect(electionProblem({ category: 'Pension', planId: 7, pensionPercent: 5, dependants: [partner] }, pension, 'GBP', today)).toBe("A pension doesn't cover dependants.");
      expect(electionProblem({ category: 'Dental', planId: 3, coverage: 'Just me', pensionPercent: 5 }, dental, 'GBP', today)).toBe('Only pension plans take a contribution.');
      expect(electionProblem({ category: 'Gym', planId: 3 }, dental, 'GBP', today)).toBe('Choose a kind of benefit.');
    });

    it('should check each dependant', () => {
      expect(dependantProblem({ ...child, name: ' ' }, today)).toBe("Give each dependant's name (up to 80 characters).");
      expect(dependantProblem({ ...child, relationship: 'Cousin' as never }, today)).toBe('Say whether each dependant is a partner or a child.');
      expect(dependantProblem({ ...child, dateOfBirth: '2030-01-01' }, today)).toBe("Give Ruby's date of birth.");
      expect(dependantProblem({ ...child, dateOfBirth: '1990-01-01' }, today)).toBe('Ruby is too old to be covered as a child (under 26).');
    });
  });

  it('should check an enrollment window', () => {
    expect(windowProblem(window)).toBeNull();
    expect(windowProblem({ ...window, name: '' })).toBe('Name the window (up to 80 characters).');
    expect(windowProblem({ ...window, closesAt: '2026-11-01' })).toBe("It can't close before it opens.");
    expect(windowProblem({ ...window, effectiveFrom: '2026-12-10' })).toBe('Choices should take effect after the window closes.');
  });
});
