export const AUDIT_ACTIONS = ['Created', 'Updated', 'Deleted', 'Downloaded', 'Refused', 'Signed in', 'Sign-in failed', 'Signed out', 'Registered'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** One field that changed, as text. Sensitive values (passwords, file contents) are never recorded. */
export type AuditChange = { field: string; from?: string; to?: string };

/**
 * One thing that happened, written by the API as it happens and never edited
 * afterwards: who did what to which record, or who was refused.
 */
export type AuditEntry = {
  id: number;
  /** ISO date and time. */
  at: string;
  actor: string;
  actorEmail?: string;
  actorRole?: string;
  action: AuditAction;
  /** The kind of record ("time-off-requests"), or "session" for sign-ins. */
  entity: string;
  entityId?: number;
  /** The person the record is about, so a person's history can be pulled together. */
  employeeId?: number;
  summary: string;
  changes?: AuditChange[];
};

export type AuditPage = { total: number; entries: AuditEntry[] };

export type AuditQuery = {
  q?: string;
  entity?: string;
  action?: string;
  employeeId?: number;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

/** What each kind of record is called in the log. */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  employees: 'Person',
  projects: 'Project',
  candidates: 'Candidate',
  'time-off-requests': 'Time off',
  courses: 'Course',
  enrollments: 'Training',
  'pay-bands': 'Pay band',
  'salary-changes': 'Salary',
  'stock-grants': 'Equity grant',
  'share-prices': 'Share price',
  goals: 'Goal',
  'review-cycles': 'Review cycle',
  reviews: 'Review',
  journeys: 'Onboarding',
  'journey-tasks': 'Checklist task',
  documents: 'Document',
  surveys: 'Survey',
  'benefit-plans': 'Benefit plan',
  'enrollment-windows': 'Enrollment window',
  'benefit-elections': 'Benefit choice',
  'special-enrollments': 'Life-event window',
  jobs: 'Job',
  offers: 'Offer',
  contracts: 'Contract',
  session: 'Sign-in',
};
