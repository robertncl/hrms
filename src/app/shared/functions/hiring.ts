import { CANDIDATE_SOURCES, Candidate } from 'src/app/infrastructure/types/candidate';
import { PAY_CURRENCIES } from 'src/app/infrastructure/types/compensation';
import { DEPARTMENTS, Employee, LOCATIONS } from 'src/app/infrastructure/types/employee';
import {
  Contract, EMPLOYMENT_TYPES, ENGAGEMENTS, EmploymentType, JOB_STATUSES, Job, Offer, OfferAction, OfferStatus, OfferTerms, RATE_UNITS, RateUnit,
} from 'src/app/infrastructure/types/hiring';
import { addMonths, isIsoDate, parseIso } from './dates';
import { offsetDate } from './journeys';
import { workingDays } from './leave';
import { MAX_BASE_SALARY, formatMoney } from './pay';

export const POSITIONS: readonly Employee['position'][] = ['Developer', 'Designer', 'QA', 'Manager'];
export const LEVELS: readonly Employee['level'][] = ['Junior', 'Middle', 'Senior', 'Lead'];
export const CANDIDATE_STATUSES = ['CV evaluation', 'Interview preparation', 'Interview Feedback', 'Approved', 'Rejected'] as const;

/** The most a contractor can be paid per day or hour: a guard against a slipped zero. */
const MAX_RATE: Record<RateUnit, number> = { Day: 5_000, Hour: 600 };
/** Longer engagements go through a new contract, so somebody looks at them again. */
export const MAX_CONTRACT_MONTHS = 24;
const HOURS_A_DAY = 8;
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{6,30}$/;

type Loose<T> = Partial<Record<keyof T, unknown>>;
type Person = Pick<Employee, 'id'>;

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max;
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const isOneOf = (list: readonly unknown[], value: unknown) => list.includes(value);
const isWhole = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function jobProblem(job: Loose<Job>, people: Person[]): string | null {
  if (!isText(job.title, 80)) return 'Give the job a title (up to 80 characters).';
  if (!isOneOf(EMPLOYMENT_TYPES, job.employmentType)) return 'Choose permanent or contract.';
  if (!isOneOf(POSITIONS, job.position)) return 'Choose a role.';
  if (!isOneOf(LEVELS, job.level)) return 'Choose a level.';
  if (!isOneOf(DEPARTMENTS, job.department)) return 'Choose a department.';
  if (!isOneOf(LOCATIONS, job.location)) return 'Choose a location.';
  if (!people.some((p) => p.id === job.hiringManagerId)) return 'Choose who they will report to.';
  if (!isWhole(job.openings, 1, 50)) return 'Openings go from 1 to 50.';
  if (!isBlank(job.description) && !isText(job.description, 2000)) return 'Keep the description under 2,000 characters.';
  if (!isOneOf(JOB_STATUSES, job.status)) return 'Unknown status.';
  return null;
}

export function candidateProblem(candidate: Loose<Candidate>, people: Person[]): string | null {
  if (!isText(candidate.firstName, 80)) return 'Enter a first name.';
  if (!isText(candidate.lastName, 80)) return 'Enter a last name.';
  if (typeof candidate.email !== 'string' || !EMAIL.test(candidate.email)) return 'Enter a valid email.';
  if (!isBlank(candidate.phone) && (typeof candidate.phone !== 'string' || !PHONE.test(candidate.phone))) return 'Enter a phone number, like +44 20 7946 0123.';
  if (!isOneOf(POSITIONS, candidate.position)) return 'Choose a role.';
  if (!isOneOf(LEVELS, candidate.level)) return 'Choose a level.';
  if (!isBlank(candidate.source) && !isOneOf(CANDIDATE_SOURCES, candidate.source)) return 'Choose where they came from.';
  if (!isOneOf(CANDIDATE_STATUSES, candidate.status)) return 'Unknown stage.';
  if (!isBlank(candidate.interviewDate) && !isIsoDate(candidate.interviewDate)) return 'Pick a real interview date.';
  if (!isBlank(candidate.interviewerId) && !people.some((p) => p.id === candidate.interviewerId)) return 'Choose an interviewer who is in People.';
  if (!isBlank(candidate.rating) && !isWhole(candidate.rating, 1, 5)) return 'Ratings go from 1 to 5.';
  if (!isBlank(candidate.feedback) && !isText(candidate.feedback, 4000)) return 'Keep the feedback under 4,000 characters.';
  return null;
}

/** Why a rate can't be saved, or null. */
export function rateProblem(rate: unknown, unit: unknown): string | null {
  if (!isOneOf(RATE_UNITS, unit)) return 'Choose a day or hourly rate.';
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return 'Enter a rate above zero.';
  const max = MAX_RATE[unit as RateUnit];
  return rate > max ? `Rates above ${max.toLocaleString('en-GB')} per ${(unit as string).toLowerCase()} aren't accepted. Check for an extra zero.` : null;
}

function termProblem(startDate: string, endDate: unknown): string | null {
  if (!isIsoDate(endDate)) return 'Pick the last day of the contract.';
  if (endDate <= startDate) return 'The contract has to end after it starts.';
  if (endDate > addMonths(startDate, MAX_CONTRACT_MONTHS)) return `A contract runs for up to ${MAX_CONTRACT_MONTHS} months. Extend it later if needed.`;
  return null;
}

/** Why an offer's terms can't be sent for approval, or null. */
export function offerProblem(offer: Loose<OfferTerms>, people: Person[], today: string): string | null {
  if (!isOneOf(EMPLOYMENT_TYPES, offer.employmentType)) return 'Choose permanent or contract.';
  if (!isText(offer.title, 80)) return 'Enter their job title (up to 80 characters).';
  if (!isOneOf(DEPARTMENTS, offer.department)) return 'Choose a department.';
  if (!isOneOf(LOCATIONS, offer.location)) return 'Choose a location.';
  if (!people.some((p) => p.id === offer.managerId)) return 'Choose who they will report to.';
  if (!isOneOf(PAY_CURRENCIES, offer.currency)) return 'Pay is in pounds (GBP) or euros (EUR).';
  if (!isIsoDate(offer.startDate) || offer.startDate < today) return "Pick a first day that hasn't passed.";
  if (offer.employmentType === 'Permanent') {
    if (!isWhole(offer.baseSalary, 1, MAX_BASE_SALARY)) return 'Enter a yearly salary, in whole units.';
    if (!isWhole(offer.probationMonths, 0, 12)) return 'Probation goes from 0 to 12 months.';
  } else {
    const problem = rateProblem(offer.rate, offer.rateUnit) ?? termProblem(offer.startDate, offer.endDate);
    if (problem) return problem;
    if (!isOneOf(ENGAGEMENTS, offer.engagement)) return 'Choose how they are engaged.';
    if (offer.engagement !== 'Direct' && !isText(offer.company, 120)) return offer.engagement === 'Agency' ? 'Name the agency.' : 'Name their company.';
  }
  if (!isWhole(offer.noticeWeeks, 0, 26)) return 'Notice goes from 0 to 26 weeks.';
  if (!isIsoDate(offer.expiresAt) || offer.expiresAt < today) return "Pick an answer-by date that hasn't passed.";
  if (offer.expiresAt > offer.startDate) return 'They need to answer by their first day.';
  if (!isBlank(offer.note) && !isText(offer.note, 1000)) return 'Keep the note under 1,000 characters.';
  return null;
}

const SHARED_TERMS = ['employmentType', 'title', 'department', 'location', 'managerId', 'startDate', 'currency', 'noticeWeeks', 'expiresAt', 'note'] as const;
const OWN_TERMS = {
  Permanent: ['baseSalary', 'probationMonths'],
  Contract: ['rate', 'rateUnit', 'endDate', 'engagement', 'company'],
} as const;

/** Only an offer's terms, and only the ones its type uses: a contract never carries a leftover salary. */
export function termsOf(offer: Loose<OfferTerms>): Loose<OfferTerms> {
  const type: EmploymentType = offer.employmentType === 'Contract' ? 'Contract' : 'Permanent';
  const keys: (keyof OfferTerms)[] = [...SHARED_TERMS, ...OWN_TERMS[type]];
  const terms = Object.fromEntries(keys.filter((key) => !isBlank(offer[key])).map((key) => [key, offer[key]])) as Loose<OfferTerms>;
  if (terms.engagement === 'Direct') delete terms.company;
  return terms;
}

/** Where an offer stands today: a sent one past its answer-by date has expired. */
export function offerStatusOn(offer: Pick<Offer, 'status' | 'expiresAt'>, today: string): OfferStatus {
  return offer.status === 'Sent' && offer.expiresAt < today ? 'Expired' : offer.status;
}

/** Still in progress: a candidate has at most one of these. */
export const isLiveOffer = (status: OfferStatus) => status !== 'Declined' && status !== 'Withdrawn';

const STEPS: Record<OfferAction, { from: OfferStatus[]; to: OfferStatus }> = {
  submit: { from: ['Draft'], to: 'Awaiting approval' },
  approve: { from: ['Awaiting approval'], to: 'Approved' },
  return: { from: ['Awaiting approval'], to: 'Draft' },
  send: { from: ['Approved'], to: 'Sent' },
  accept: { from: ['Sent'], to: 'Accepted' },
  decline: { from: ['Sent', 'Expired'], to: 'Declined' },
  withdraw: { from: ['Draft', 'Awaiting approval', 'Approved', 'Sent', 'Expired', 'Accepted'], to: 'Withdrawn' },
};

/** Where `action` takes an offer, or null when it can't be done from here. */
export function nextOfferStatus(status: OfferStatus, action: unknown): OfferStatus | null {
  const step = Object.hasOwn(STEPS, String(action)) ? STEPS[action as OfferAction] : undefined;
  return step?.from.includes(status) ? step.to : null;
}

const PERMANENT_CHECKS = ['Right to work checked', 'References received', 'Employment contract signed', 'Bank and tax details received'];
const CONTRACT_CHECKS = ['Right to work checked', 'Contract for services signed', 'Tax status decided (IR35 in the UK)', 'Insurance certificate received', 'Confidentiality agreement signed'];

/** What has to be on file before someone can be added to People. */
export const preStartChecks = (type: EmploymentType | undefined) => (type === 'Contract' ? CONTRACT_CHECKS : PERMANENT_CHECKS);

export const checksDone = (candidate: Pick<Candidate, 'checks'>, type: EmploymentType | undefined) =>
  preStartChecks(type).every((name) => !!candidate.checks?.[name]);

/** Somebody's contract that ends last: what they are on now, or will be. */
export function latestContract<T extends Pick<Contract, 'employeeId' | 'endDate'>>(contracts: T[], employeeId: number): T | undefined {
  return contracts.filter((c) => c.employeeId === employeeId).sort((a, b) => a.endDate.localeCompare(b.endDate)).at(-1);
}

/** An extension picks up the day after the last contract, or today if that has already lapsed. */
export function extensionStart(last: Pick<Contract, 'endDate'>, today: string): string {
  const next = offsetDate(last.endDate, 1);
  return next < today ? today : next;
}

export function extensionProblem(extension: Loose<Contract>, last: Pick<Contract, 'endDate'>, today: string): string | null {
  return rateProblem(extension.rate, extension.rateUnit) ?? termProblem(extensionStart(last, today), extension.endDate);
}

/** "£450 a day". */
export function formatRate(rate: number, unit: RateUnit, currency: string): string {
  return `${formatMoney(rate, currency, Number.isInteger(rate) ? 0 : 2)} ${unit === 'Day' ? 'a day' : 'an hour'}`;
}

/** What a contract costs if every working day is worked. */
export function contractCost(terms: { rate?: number; rateUnit?: RateUnit; startDate?: string; endDate?: string; location?: string }): number {
  if (!terms.rate || !terms.startDate || !terms.endDate) return 0;
  const days = workingDays(terms.startDate, terms.endDate, terms.location);
  return Math.round(days * terms.rate * (terms.rateUnit === 'Hour' ? HOURS_A_DAY : 1));
}

const longDate = (date: string) => parseIso(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const weeks = (n: number) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

/** The letter that goes with an offer. */
export function offerLetter(offer: Offer, managerName: string): string {
  const [firstName] = offer.candidateName.split(' ');
  const lines = offer.employmentType === 'Contract'
    ? [
        `Rate: ${formatRate(offer.rate ?? 0, offer.rateUnit ?? 'Day', offer.currency)}`,
        `Term: ${longDate(offer.startDate)} to ${longDate(offer.endDate ?? offer.startDate)}`,
        `Engaged: ${offer.engagement === 'Direct' ? 'directly with you' : `through ${offer.company}`}`,
      ]
    : [
        `Salary: ${formatMoney(offer.baseSalary ?? 0, offer.currency)} a year`,
        `First day: ${longDate(offer.startDate)}`,
        `Probation: ${offer.probationMonths ? `${offer.probationMonths} ${offer.probationMonths === 1 ? 'month' : 'months'}` : 'none'}`,
      ];
  return `Dear ${firstName},

We are delighted to offer you ${offer.employmentType === 'Contract' ? 'a contract as' : 'the permanent role of'} ${offer.title} in our ${offer.department} team${offer.location === 'Remote' ? ', working remotely' : `, based in ${offer.location}`}. You will report to ${managerName}.

${lines.join('\n')}
Notice: ${offer.noticeWeeks ? weeks(offer.noticeWeeks) : 'none'}

Please let us know by ${longDate(offer.expiresAt)}. This offer depends on the usual pre-start checks.

Kind regards,
The People Team`;
}
