import { PayCurrency } from './compensation';

export const BENEFIT_CATEGORIES = ['Health', 'Dental', 'Vision', 'Life cover', 'Pension'] as const;
export type BenefitCategory = (typeof BENEFIT_CATEGORIES)[number];

/** Who a plan covers. Pension and life cover are always just the person. */
export const COVERAGES = ['Just me', 'Me and partner', 'Me and children', 'Family'] as const;
export type Coverage = (typeof COVERAGES)[number];

/** A month's cost, split into what the person pays and what ACME pays. */
export type MonthlyCost = { employee: number; employer: number };

/** Pension plans are a share of salary, not a fixed price. */
export type PensionTerms = { minPercent: number; maxPercent: number; employerMatchUpTo: number };

export type BenefitPlan = {
  id: number;
  category: BenefitCategory;
  name: string;
  summary: string;
  provider: string;
  /** Prices per pay currency and coverage. Absent for pension plans. */
  monthly?: Partial<Record<PayCurrency, Partial<Record<Coverage, MonthlyCost>>>>;
  pension?: PensionTerms;
};

export const RELATIONSHIPS = ['Partner', 'Child'] as const;
export type Dependant = { name: string; relationship: (typeof RELATIONSHIPS)[number]; dateOfBirth: string };

/**
 * One person's choice for one category, from a date on. A newer choice for
 * the same category replaces it from its own date; the old ones are kept as
 * history. No `planId` means they opted out.
 */
export type BenefitElection = {
  id: number;
  employeeId: number;
  category: BenefitCategory;
  planId?: number;
  coverage?: Coverage;
  dependants?: Dependant[];
  /** Pension: the share of salary the person puts in. */
  pensionPercent?: number;
  effectiveFrom: string;
  submittedAt: string;
  /** Why they could choose: the window's name, "New joiner" or a life event. */
  reason: string;
};

/** The yearly open enrollment: choices made in it take effect on `effectiveFrom`. */
export type EnrollmentWindow = { id: number; name: string; opensAt: string; closesAt: string; effectiveFrom: string };

export const LIFE_EVENTS = ['New baby or adoption', 'Marriage or partnership', 'Separation', 'Lost other cover'] as const;

/** A short window HR opens for one person after a life event. */
export type SpecialEnrollment = { id: number; employeeId: number; reason: (typeof LIFE_EVENTS)[number]; until: string; grantedBy: string; grantedAt: string };

/** How long a new joiner has to choose. */
export const JOINER_DAYS = 30;
