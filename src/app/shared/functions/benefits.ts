import {
  BENEFIT_CATEGORIES,
  BenefitCategory,
  BenefitElection,
  BenefitPlan,
  COVERAGES,
  Coverage,
  Dependant,
  EnrollmentWindow,
  JOINER_DAYS,
  MonthlyCost,
  RELATIONSHIPS,
  SpecialEnrollment,
} from 'src/app/infrastructure/types/benefits';
import { PayCurrency } from 'src/app/infrastructure/types/compensation';
import { firstOfNextMonth, isIsoDate, parseIso, toIsoDate } from './dates';

const addDays = (date: string, days: number) => {
  const d = parseIso(date);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
};

/** Whether someone may change their benefits today, why, until when, and from when a change applies. */
export type ChangeWindow =
  | { open: true; reason: string; until: string; effectiveFrom: string }
  | { open: false; nextOpens?: string };

export function changeWindow(
  employee: { id: number; startDate?: string },
  windows: EnrollmentWindow[],
  specials: SpecialEnrollment[],
  today: string,
): ChangeWindow {
  const window = windows.find((w) => w.opensAt <= today && today <= w.closesAt);
  if (window) return { open: true, reason: window.name, until: window.closesAt, effectiveFrom: window.effectiveFrom };
  // Anything other than the yearly window takes effect from the next month.
  if (employee.startDate && employee.startDate <= today) {
    const until = addDays(employee.startDate, JOINER_DAYS);
    if (today <= until) return { open: true, reason: 'New joiner', until, effectiveFrom: firstOfNextMonth(today) };
  }
  const special = specials.filter((s) => s.employeeId === employee.id && today <= s.until).sort((a, b) => b.until.localeCompare(a.until))[0];
  if (special) return { open: true, reason: special.reason, until: special.until, effectiveFrom: firstOfNextMonth(today) };
  const next = windows.filter((w) => w.opensAt > today).sort((a, b) => a.opensAt.localeCompare(b.opensAt))[0];
  return { open: false, ...(next ? { nextOpens: next.opensAt } : {}) };
}

/** The choice in force on `asOf` for each category, and any made for a later date. */
export function electionsFor(elections: BenefitElection[], employeeId: number, asOf: string) {
  const own = elections.filter((e) => e.employeeId === employeeId)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id - b.id);
  return BENEFIT_CATEGORIES.map((category) => {
    const mine = own.filter((e) => e.category === category);
    return {
      category,
      current: mine.filter((e) => e.effectiveFrom <= asOf).at(-1),
      upcoming: mine.filter((e) => e.effectiveFrom > asOf).at(-1),
    };
  });
}

/** Coverages a plan can be bought at, in the given currency. */
export function coveragesOf(plan: BenefitPlan, currency: PayCurrency): Coverage[] {
  if (plan.pension) return ['Just me'];
  return COVERAGES.filter((c) => plan.monthly?.[currency]?.[c]);
}

/**
 * A month's cost of one choice. Pension is a share of salary: the person's
 * percentage, matched by ACME up to its limit.
 */
export function monthlyCost(
  plan: BenefitPlan | undefined,
  election: Pick<BenefitElection, 'coverage' | 'pensionPercent'>,
  currency: PayCurrency,
  yearlySalary: number | undefined,
): MonthlyCost {
  if (!plan) return { employee: 0, employer: 0 };
  if (plan.pension) {
    const percent = election.pensionPercent ?? 0;
    const monthly = (yearlySalary ?? 0) / 12;
    return {
      employee: Math.round((monthly * percent) / 100),
      employer: Math.round((monthly * Math.min(percent, plan.pension.employerMatchUpTo)) / 100),
    };
  }
  return plan.monthly?.[currency]?.[election.coverage ?? 'Just me'] ?? { employee: 0, employer: 0 };
}

/** Which dependants a coverage needs: a partner, at least one child, or both. */
function needs(coverage: Coverage) {
  return {
    partner: coverage === 'Me and partner' || coverage === 'Family',
    children: coverage === 'Me and children' || coverage === 'Family',
  };
}

/** Why a dependant's details can't be accepted, or null. */
export function dependantProblem(d: Partial<Record<keyof Dependant, unknown>>, today: string): string | null {
  if (typeof d.name !== 'string' || !d.name.trim() || d.name.length > 80) return "Give each dependant's name (up to 80 characters).";
  if (!RELATIONSHIPS.includes(d.relationship as Dependant['relationship'])) return 'Say whether each dependant is a partner or a child.';
  if (!isIsoDate(d.dateOfBirth) || d.dateOfBirth > today) return `Give ${d.name.trim()}'s date of birth.`;
  if (d.relationship === 'Child' && d.dateOfBirth < addDays(today, -26 * 365)) return `${d.name.trim()} is too old to be covered as a child (under 26).`;
  return null;
}

/** Why a choice can't be accepted, or null. `plan` is undefined when opting out. */
export function electionProblem(
  election: Partial<Record<keyof BenefitElection, unknown>>,
  plan: BenefitPlan | undefined,
  currency: PayCurrency,
  today: string,
): string | null {
  if (!BENEFIT_CATEGORIES.includes(election.category as BenefitCategory)) return 'Choose a kind of benefit.';
  if (election.planId === undefined || election.planId === null) {
    // Opting out: nothing else may come with it.
    return election.coverage || (election.dependants as unknown[] | undefined)?.length || election.pensionPercent !== undefined
      ? 'Opting out has no coverage, dependants or contribution.'
      : null;
  }
  if (!plan) return 'Choose one of the plans on offer.';
  if (plan.category !== election.category) return `That isn't a ${String(election.category).toLowerCase()} plan.`;
  if (plan.pension) {
    const p = election.pensionPercent;
    if (typeof p !== 'number' || !Number.isInteger(p) || p < plan.pension.minPercent || p > plan.pension.maxPercent) {
      return `Choose a contribution from ${plan.pension.minPercent}% to ${plan.pension.maxPercent}%.`;
    }
    if (election.coverage && election.coverage !== 'Just me') return 'A pension covers just you.';
    if ((election.dependants as unknown[] | undefined)?.length) return "A pension doesn't cover dependants.";
    return null;
  }
  if (election.pensionPercent !== undefined) return 'Only pension plans take a contribution.';
  const coverage = election.coverage as Coverage;
  if (!coveragesOf(plan, currency).includes(coverage)) return `${plan.name} isn't offered for “${String(election.coverage)}”.`;
  const dependants = (election.dependants ?? []) as Partial<Dependant>[];
  if (!Array.isArray(dependants) || dependants.length > 10) return 'List up to 10 dependants.';
  for (const d of dependants) {
    const problem = dependantProblem(d, today);
    if (problem) return problem;
  }
  const partners = dependants.filter((d) => d.relationship === 'Partner').length;
  const children = dependants.filter((d) => d.relationship === 'Child').length;
  const need = needs(coverage);
  if (partners > 1) return 'Only one partner can be covered.';
  if (need.partner !== (partners === 1)) return need.partner ? `“${coverage}” needs your partner's details.` : `“${coverage}” doesn't cover a partner.`;
  if (need.children !== (children > 0)) return need.children ? `“${coverage}” needs at least one child's details.` : `“${coverage}” doesn't cover children.`;
  return null;
}

/** Total a month across current choices: what the person pays, and what ACME adds. */
export function totalMonthly(costs: MonthlyCost[]): MonthlyCost {
  return costs.reduce((sum, c) => ({ employee: sum.employee + c.employee, employer: sum.employer + c.employer }), { employee: 0, employer: 0 });
}

/** Why a plan can't be saved, or null. */
export function planProblem(plan: Partial<Record<keyof BenefitPlan, unknown>>): string | null {
  const isText = (value: unknown, max: number) => typeof value === 'string' && !!value.trim() && value.length <= max;
  const isTerms = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!BENEFIT_CATEGORIES.includes(plan.category as BenefitPlan['category'])) return 'Choose one of the benefit categories.';
  if (!isText(plan.name, 80)) return 'Name the plan (up to 80 characters).';
  if (!isText(plan.summary, 500)) return 'Describe the plan (up to 500 characters).';
  if (!isText(plan.provider, 80)) return 'Name the provider (up to 80 characters).';
  // A pension is a share of salary; everything else has monthly prices.
  if (!isTerms(plan.category === 'Pension' ? plan.pension : plan.monthly)) return 'Set what the plan costs.';
  return null;
}

/** Why an enrollment window can't be saved, or null. */
export function windowProblem(w: Partial<Record<keyof EnrollmentWindow, unknown>>): string | null {
  if (typeof w.name !== 'string' || !w.name.trim() || w.name.length > 80) return 'Name the window (up to 80 characters).';
  if (![w.opensAt, w.closesAt, w.effectiveFrom].every(isIsoDate)) return 'Fill in every date.';
  if ((w.closesAt as string) < (w.opensAt as string)) return "It can't close before it opens.";
  if ((w.effectiveFrom as string) <= (w.closesAt as string)) return 'Choices should take effect after the window closes.';
  return null;
}
