import { Department, Employee, LOCATIONS } from './employee';
import { PayCurrency } from './compensation';

/** Permanent staff are employees; contract staff work for a fixed term at a rate. */
export const EMPLOYMENT_TYPES = ['Permanent', 'Contract'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export type WorkLocation = (typeof LOCATIONS)[number];

export const JOB_STATUSES = ['Draft', 'Open', 'On hold', 'Filled', 'Closed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** A job being hired for. Candidates apply to one. */
export type Job = {
  id: number;
  title: string;
  position: Employee['position'];
  level: Employee['level'];
  department: Department;
  location: WorkLocation;
  employmentType: EmploymentType;
  /** How many people to hire. The job is filled once that many have joined. */
  openings: number;
  /** Who the new person will report to. */
  hiringManagerId: number;
  description?: string;
  status: JobStatus;
  createdBy?: string;
  createdAt?: string;
  /** Worked out by the API: candidates still in play, and people hired. */
  candidateCount?: number;
  hiredCount?: number;
};

export const OFFER_STATUSES = ['Draft', 'Awaiting approval', 'Approved', 'Sent', 'Accepted', 'Declined', 'Withdrawn'] as const;
/** Expired is worked out: a sent offer past its answer-by date. */
export type OfferStatus = (typeof OFFER_STATUSES)[number] | 'Expired';
export type OfferAction = 'submit' | 'approve' | 'return' | 'send' | 'accept' | 'decline' | 'withdraw';

export const RATE_UNITS = ['Day', 'Hour'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/** How a contractor is engaged: through an agency, their own company, or directly. */
export const ENGAGEMENTS = ['Agency', 'Own company', 'Direct'] as const;
export type Engagement = (typeof ENGAGEMENTS)[number];

/** What HR approves and the candidate is sent. Permanent and contract offers fill in different parts. */
export type OfferTerms = {
  employmentType: EmploymentType;
  title: string;
  department: Department;
  location: WorkLocation;
  managerId: number;
  startDate: string;
  currency: PayCurrency;
  noticeWeeks: number;
  /** The last day to answer. */
  expiresAt: string;
  note?: string;
  // Permanent
  baseSalary?: number;
  probationMonths?: number;
  // Contract
  rate?: number;
  rateUnit?: RateUnit;
  endDate?: string;
  engagement?: Engagement;
  /** The agency, or the contractor's own company. */
  company?: string;
};

export type Offer = OfferTerms & {
  id: number;
  candidateId: number;
  candidateName: string;
  status: OfferStatus;
  createdBy?: string;
  createdAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  sentAt?: string;
  answeredAt?: string;
  /** Why HR sent it back, or the candidate said no. */
  reason?: string;
  /** Set once they are hired: from then on it is that person's pay, and as private. */
  employeeId?: number;
};

/** One term of a contractor's engagement. An extension is a new one, so the history stays. */
export type Contract = {
  id: number;
  employeeId: number;
  startDate: string;
  endDate: string;
  engagement: Engagement;
  company?: string;
  noticeWeeks: number;
  /** Left out for anyone who may not see this person's pay. */
  rate?: number;
  rateUnit?: RateUnit;
  currency?: PayCurrency;
  createdBy?: string;
  createdAt?: string;
};

/** Contracts this close to their end need someone to extend them or let them go. */
export const CONTRACT_NOTICE_DAYS = 30;
