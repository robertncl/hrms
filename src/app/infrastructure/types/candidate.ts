import { EmploymentType, OfferStatus } from './hiring';

export const CANDIDATE_SOURCES = ['Job board', 'Referral', 'Agency', 'Company site', 'Approached by us'] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];

/** A check finished before someone starts: when, and by whom. */
export type CheckStamp = { doneAt: string; doneBy: string };

export type CandidateStatus =
  | 'CV evaluation'
  | 'Interview preparation'
  | 'Interview Feedback'
  | 'Approved'
  | 'Rejected';

export type Candidate = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  position: string;
  level: string;
  status: string;
  offerAccepted: boolean;
  appliedAt?: string;
  interviewDate?: string;
  interviewerId?: number;
  rating?: number;
  feedback?: string;
  employeeId?: number;
  /** The job they applied for. */
  jobId?: number;
  source?: CandidateSource;
  phone?: string;
  /** Checks done before they start, by name (see preStartChecks). */
  checks?: Record<string, CheckStamp>;
  /** Worked out by the API from their job and latest offer. */
  jobTitle?: string;
  employmentType?: EmploymentType;
  offerStatus?: OfferStatus;
  offerExpiresAt?: string;
};
