import { AuditChange, AuditEntry } from '../infrastructure/types/audit';
import { reviewStage } from '../shared/functions/performance';

type Row = { id: number } & Record<string, unknown>;
type Person = { id: number; firstName: string; lastName: string };

/** The most entries kept: the oldest go first, so the demo's storage stays bounded. */
export const AUDIT_LIMIT = 2000;
/** How many of those may be failed sign-ins before they make way for everything else. Anyone can cause one, without an account. */
export const FAILED_SIGN_IN_LIMIT = 500;

/** Never written to the log, whatever the record. */
const SECRET_FIELDS = new Set(['password', 'passwordHash', 'content', 'token', 'respondents', 'dependants']);
/** Worked out by the API rather than stored, or bookkeeping that would only add noise. */
const NOISE_FIELDS = new Set(['id', 'isAvailable', 'stage', 'updatedAt', 'updatedBy', 'decidedAt', 'decidedBy', 'proposedAt', 'proposedBy', 'startedAt', 'startedBy', 'doneAt', 'doneBy', 'createdAt', 'createdBy', 'approvedAt', 'approvedBy', 'sentAt', 'answeredAt', 'candidateName']);
/** How an offer's step reads in the log. */
const OFFER_VERBS: Record<string, string> = {
  Draft: 'Returned', 'Awaiting approval': 'Submitted', Approved: 'Approved', Sent: 'Sent', Accepted: 'Recorded acceptance of', Declined: 'Recorded refusal of', Withdrawn: 'Withdrew',
};
const MAX_CHANGES = 15;
const MAX_VALUE = 120;

const NOUNS: Record<string, string> = {
  employees: 'person',
  projects: 'project',
  candidates: 'candidate',
  'time-off-requests': 'time-off request',
  courses: 'course',
  enrollments: 'training assignment',
  'pay-bands': 'pay band',
  'salary-changes': 'salary change',
  'stock-grants': 'equity grant',
  'share-prices': 'share price',
  goals: 'goal',
  'review-cycles': 'review cycle',
  reviews: 'review',
  journeys: 'checklist',
  'journey-tasks': 'checklist task',
  documents: 'document',
  surveys: 'survey',
  'benefit-plans': 'benefit plan',
  'enrollment-windows': 'enrollment window',
  'benefit-elections': 'benefit choice',
  'special-enrollments': 'life-event window',
  jobs: 'job',
  offers: 'offer',
  contracts: 'contract',
};

/** A field's value as short text. */
export function auditValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  let text: string;
  if (Array.isArray(value)) text = value.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(', ');
  else if (typeof value === 'object') text = JSON.stringify(value);
  else text = String(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
}

/** What changed between two versions of a record, field by field, leaving out secrets and noise. */
export function diffRows(before: Row | undefined, after: Row | undefined): AuditChange[] {
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: AuditChange[] = [];
  for (const field of fields) {
    if (SECRET_FIELDS.has(field) || NOISE_FIELDS.has(field)) continue;
    // Checks are kept with who did each and when; which ones are done is what changed.
    const read = (row: Row | undefined) => auditValue(field === 'checks' && row?.[field] ? Object.keys(row[field] as object) : row?.[field]);
    const from = read(before);
    const to = read(after);
    if (from !== to) changes.push({ field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) });
  }
  return changes.slice(0, MAX_CHANGES);
}

const fullName = (person: Person | undefined) => (person ? `${person.firstName} ${person.lastName}` : undefined);

/** The record's own name, where it has one ("Liam Chen", "Security Basics", "Senior Developer GBP band"). */
function label(collection: string, row: Row | undefined): string | undefined {
  if (!row) return undefined;
  switch (collection) {
    case 'employees':
    case 'candidates':
      return `${row['firstName'] ?? ''} ${row['lastName'] ?? ''}`.trim() || undefined;
    case 'courses':
    case 'goals':
    case 'journey-tasks':
    case 'documents':
      return row['title'] ? `“${row['title']}”` : undefined;
    case 'projects':
    case 'review-cycles':
      return row['name'] ? `“${row['name']}”` : undefined;
    case 'jobs':
      return row['title'] ? `“${row['title']}”` : undefined;
    case 'offers':
      return row['candidateName'] ? `to ${row['candidateName']}` : undefined;
    case 'surveys':
      return row['title'] ? `“${row['title']}”` : undefined;
    case 'benefit-plans':
    case 'enrollment-windows':
      return row['name'] ? `“${row['name']}”` : undefined;
    case 'benefit-elections':
      return typeof row['category'] === 'string' ? `(${(row['category'] as string).toLowerCase()})` : undefined;
    case 'pay-bands':
      return `${row['level']} ${row['position']} (${row['currency']})`;
    case 'share-prices':
      return row['pricePerShare'] !== undefined ? `of $${row['pricePerShare']}` : undefined;
    case 'journeys':
      return typeof row['kind'] === 'string' ? `(${(row['kind'] as string).toLowerCase()})` : undefined;
    default:
      return undefined;
  }
}

/**
 * One log entry for a change the API made. Returns null when nothing a reader
 * would care about changed.
 */
export function describeChange(
  collection: string,
  method: string,
  before: Row | undefined,
  after: Row | undefined,
  people: Person[],
): Pick<AuditEntry, 'action' | 'entity' | 'entityId' | 'employeeId' | 'summary' | 'changes'> | null {
  const row = after ?? before;
  if (!row) return null;
  const employeeId = collection === 'employees' ? row.id : typeof row['employeeId'] === 'number' ? (row['employeeId'] as number) : undefined;
  const person = fullName(people.find((p) => p.id === employeeId));
  const forWhom = collection !== 'employees' && collection !== 'offers' && person ? ` for ${person}` : '';
  const noun = NOUNS[collection] ?? collection;
  const name = label(collection, row);
  const what = `${noun}${name ? ` ${name}` : ''}${forWhom}`;

  if (method === 'POST') {
    return { action: 'Created', entity: collection, entityId: row.id, employeeId, summary: `Added ${what}`, changes: diffRows(undefined, after) };
  }
  if (method === 'DELETE') {
    return { action: 'Deleted', entity: collection, entityId: row.id, employeeId, summary: `Removed ${what}`, changes: diffRows(before, undefined) };
  }

  // Reviews hold free text: log where the review got to, not what it says.
  if (collection === 'reviews') {
    const from = reviewStage((before ?? {}) as Parameters<typeof reviewStage>[0]);
    const to = reviewStage((after ?? {}) as Parameters<typeof reviewStage>[0]);
    const step = to === from
      ? 'Saved a draft of'
      : to === 'Manager review' ? 'Submitted the self review in' : to === 'Shared' ? 'Shared' : 'Acknowledged';
    return { action: 'Updated', entity: collection, entityId: row.id, employeeId, summary: `${step} the ${noun}${forWhom}`, changes: to === from ? [] : [{ field: 'stage', from, to }] };
  }

  // Acknowledging a policy is the one change people make to a document.
  if (collection === 'documents') {
    const was = (before?.['acknowledgements'] as unknown[] | undefined)?.length ?? 0;
    const now = (after?.['acknowledgements'] as unknown[] | undefined)?.length ?? 0;
    if (now > was) return { action: 'Updated', entity: collection, entityId: row.id, summary: `Acknowledged ${what}`, changes: [] };
  }

  const changes = diffRows(before, after);
  // Done stamps are bookkeeping on everything else, but ticking a task is the change itself.
  if (collection === 'journey-tasks' && !!before?.['doneAt'] !== !!after?.['doneAt']) {
    changes.unshift({ field: 'done', from: before?.['doneAt'] ? 'yes' : 'no', to: after?.['doneAt'] ? 'yes' : 'no' });
  }
  if (!changes.length) return null;
  let verb = 'Updated';
  const status = changes.find((c) => c.field === 'status');
  if (status && (collection === 'time-off-requests' || collection === 'salary-changes')) {
    verb = status.to === 'Approved' ? 'Approved' : status.to === 'Rejected' ? 'Declined' : verb;
  }
  if (collection === 'offers' && status) {
    verb = OFFER_VERBS[status.to ?? ''] ?? verb;
  }
  if (collection === 'surveys' && status) {
    verb = status.to === 'Open' ? 'Opened' : status.to === 'Closed' ? 'Closed' : verb;
  }
  if (collection === 'journey-tasks' && !!before?.['doneAt'] !== !!after?.['doneAt']) {
    verb = after?.['doneAt'] ? 'Ticked off' : 'Unticked';
  }
  return { action: 'Updated', entity: collection, entityId: row.id, employeeId, summary: `${verb} ${what}`, changes };
}

/** A few entries from before the demo's data was loaded, so the log doesn't start empty. */
export function seedAuditLog(today = new Date()): AuditEntry[] {
  const at = (daysAgo: number, hour: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, 12).toISOString();
  const hr = { actor: 'Alex Morgan', actorEmail: 'admin@acme.com', actorRole: 'HR Administrator' };
  const lead = { actor: 'Olivia Bennett', actorEmail: 'lead@acme.com', actorRole: 'Team Lead' };
  const entries: Omit<AuditEntry, 'id'>[] = [
    { ...hr, at: at(40, 9), action: 'Signed in', entity: 'session', summary: 'Signed in' },
    { ...hr, at: at(40, 9), action: 'Updated', entity: 'salary-changes', employeeId: 6, summary: 'Declined salary change for Ethan Novak', changes: [{ field: 'status', from: 'Pending', to: 'Rejected' }] },
    { ...lead, at: at(12, 10), action: 'Signed in', entity: 'session', summary: 'Signed in' },
    { ...hr, at: at(12, 11), action: 'Created', entity: 'review-cycles', entityId: 2, summary: 'Added review cycle “Year-end review”' },
    { ...lead, at: at(3, 14), action: 'Created', entity: 'salary-changes', employeeId: 2, summary: 'Added salary change for Liam Chen', changes: [{ field: 'baseSalary', to: '90000' }, { field: 'reason', to: 'Market adjustment' }] },
    { ...lead, at: at(2, 16), action: 'Refused', entity: 'reviews', employeeId: 9, summary: 'Refused: You can only do this for people who report to you.' },
    { actor: 'charlotte.dubois@acme.co', at: at(1, 8), action: 'Sign-in failed', entity: 'session', summary: 'Failed sign-in for charlotte.dubois@acme.co' },
  ];
  return entries.map((e, i) => ({ ...e, id: i + 1 }));
}

/** Keeps the newest entries within the limit. */
export function appendAudit(log: AuditEntry[], entry: Omit<AuditEntry, 'id'>): AuditEntry[] {
  const next = [...log, { ...entry, id: (log.at(-1)?.id ?? 0) + 1 }];
  if (next.length <= AUDIT_LIMIT) return next;
  const failed = next.filter((e) => e.action === 'Sign-in failed');
  // Otherwise trying enough wrong passwords would push out the record of what people did.
  const oldest = failed.length > FAILED_SIGN_IN_LIMIT ? failed[0] : next[0];
  return next.filter((e) => e !== oldest).slice(-AUDIT_LIMIT);
}

