import { Candidate } from 'src/app/infrastructure/types/candidate';
import { Course, Enrollment } from 'src/app/infrastructure/types/course';
import { Employee } from 'src/app/infrastructure/types/employee';
import { isOverdue } from 'src/app/pages/learning/learning';
import { TimeOffRequest } from 'src/app/infrastructure/types/time-off-request.type';
import {
  DAY_MS,
  clashInfo,
  absenceType,
  formatRange,
  midnight,
  parseDay,
} from 'src/app/shared/functions/absence';
import { CONTRACT_NOTICE_DAYS } from 'src/app/infrastructure/types/hiring';
import { daysUntil, toIsoDate } from 'src/app/shared/functions/dates';
import { workingDays } from 'src/app/shared/functions/leave';
import { inScope, scopeOf } from 'src/app/shared/functions/org';
import { SalaryChange } from 'src/app/infrastructure/types/compensation';
import { Review, ReviewCycle } from 'src/app/infrastructure/types/performance';
import { Journey, JourneyTask } from 'src/app/infrastructure/types/journey';
import { canDoTask } from 'src/app/pages/journeys/journeys';
import { DocumentRecord } from 'src/app/infrastructure/types/document';
import { daysToExpiry, hasAcknowledged } from 'src/app/shared/functions/documents';
import { Survey } from 'src/app/infrastructure/types/survey';
import { BenefitElection, EnrollmentWindow, JOINER_DAYS } from 'src/app/infrastructure/types/benefits';
import { formatChange, formatMoney, percentChange, previousSalary } from 'src/app/shared/functions/pay';

export type QueueKind = 'all' | 'timeoff' | 'hiring' | 'training' | 'pay' | 'reviews' | 'tasks';

/** Who the queue is for: it lists only what they can act on. */
export type QueueViewer = {
  canApprove: boolean;
  canHire: boolean;
  canAssign: boolean;
  /** Their own People record; without assign rights they see only their own training. */
  employeeId?: number;
  /**
   * False for people limited to their own reporting line (a team lead): they
   * see time off and training only for those who report to them. Defaults to
   * true.
   */
  orgWide?: boolean;
  /** HR: decides salary changes others have proposed. */
  canDecidePay?: boolean;
  /** Writes the manager's side of reviews for the people in scope. */
  canReview?: boolean;
  /** Runs onboarding and offboarding: HR's checklist tasks are theirs. */
  runsJourneys?: boolean;
  /** Files other people's documents: lapsing ones are theirs to chase. */
  managesDocuments?: boolean;
};

/** Onboarding and offboarding under way, for the Tasks tab. */
export type QueueJourneys = { journeys: Journey[]; tasks: JourneyTask[] };

/** Reviews and the cycles they belong to, for the Reviews tab. */
export type QueuePerformance = { reviews: Review[]; cycles: ReviewCycle[] };

export const EVERYTHING: QueueViewer = { canApprove: true, canHire: true, canAssign: true };

/** One thing waiting on the signed-in user, from either side of the app. */
export type QueueItem = {
  id: string;
  kind: 'timeoff' | 'hiring' | 'training' | 'pay' | 'reviews' | 'tasks';
  name: string;
  what: string;
  note: string;
  tag?: string;
  /**
   * Which ACME status set the tag takes: a deadline or clash is a warning,
   * anything already overdue is danger.
   */
  tone?: 'warning' | 'danger';
  /** Urgent items float to the top and are counted in the page summary. */
  urgent: boolean;
  primary: string;
  secondary: string;
  link: (string | number)[];
  /** Set when the item can be approved straight from the queue. */
  request?: TimeOffRequest;
};

function timeOffItems(
  requests: TimeOffRequest[],
  employees: Employee[],
  today: Date,
): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayMs = midnight(today).getTime();

  return requests
    .filter((request) => request.status === 'Pending')
    .slice()
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((request) => {
      const location = employees.find((e) => e.id === request.employeeId)?.location;
      const days = workingDays(request.startDate, request.endDate, location);
      const startsIn = Math.round((parseDay(request.startDate) - todayMs) / DAY_MS);
      const { text: clashText, clash } = clashInfo(request, requests, employees);

      // Soonest-starting requests are the ones that genuinely can't wait.
      const imminent = startsIn >= 0 && startsIn <= 3;
      const tag = imminent
        ? startsIn === 0
          ? 'Starts today'
          : startsIn === 1
            ? 'Starts tomorrow'
            : `Starts in ${startsIn} days`
        : clash
          ? 'Clash'
          : undefined;

      const comment = request.comment?.trim();
      return {
        id: `timeoff-${request.id}`,
        kind: 'timeoff' as const,
        name: names.get(request.employeeId) ?? `Employee #${request.employeeId}`,
        what: `${absenceType(request.type)} · ${formatRange(request.startDate, request.endDate)}`,
        note: `${days} ${days === 1 ? 'day' : 'days'} · ${clashText}${comment ? ` “${comment}”` : ''}`,
        tag,
        tone: tag ? ('warning' as const) : undefined,
        urgent: imminent,
        primary: 'Approve',
        secondary: 'Open',
        link: ['/work/time-off'],
        request,
      };
    });
}

/** What someone has to do about an offer now, or null while it is with somebody else. */
function offerStep(candidate: Candidate, canDecidePay: boolean, today: Date): { what: string; primary: string; tag?: string } | null {
  switch (candidate.offerStatus) {
    case 'Draft':
      return { what: 'Offer in draft', primary: 'Finish offer' };
    case 'Awaiting approval':
      return canDecidePay ? { what: 'Offer to approve', primary: 'Review' } : null;
    case 'Approved':
      return { what: 'Offer approved', primary: 'Send offer' };
    case 'Sent':
      // Worth a nudge in its last two days, not before.
      return candidate.offerExpiresAt && daysUntil(candidate.offerExpiresAt, toIsoDate(today)) <= 2
        ? { what: 'Offer needs an answer', primary: 'Chase' } : null;
    case 'Expired':
      return { what: 'Offer expired', primary: 'Decide', tag: 'Expired' };
    case 'Declined':
      return { what: 'Offer declined', primary: 'Decide' };
    default:
      return { what: 'Offer to write', primary: 'Write offer' };
  }
}

/** Contracts about to run out, unless the person's offboarding is already under way. */
function contractItems(employees: Employee[], journeys: Journey[], today: Date): QueueItem[] {
  const todayIso = toIsoDate(today);
  const leaving = new Set(journeys.filter((j) => j.kind === 'Offboarding' && j.status !== 'Cancelled').map((j) => j.employeeId));
  return employees
    .filter((e) => e.contractEndsAt && !leaving.has(e.id) && daysUntil(e.contractEndsAt, todayIso) <= CONTRACT_NOTICE_DAYS)
    .map((e) => {
      const days = daysUntil(e.contractEndsAt!, todayIso);
      const urgent = days <= 7;
      return {
        id: `contract-${e.id}`,
        kind: 'hiring' as const,
        name: `${e.firstName} ${e.lastName}`,
        what: days < 0 ? 'Contract has ended' : 'Contract ending',
        note: `${days < 0 ? 'Ended' : 'Last day'} ${formatRange(e.contractEndsAt!, e.contractEndsAt!)}. Extend it, or start offboarding.`,
        tag: urgent ? (days < 0 ? 'Ended' : days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'} left`) : undefined,
        tone: urgent ? ('danger' as const) : undefined,
        urgent,
        primary: 'Decide',
        secondary: 'Open',
        link: ['/recruitment/contracts'],
      };
    });
}

function hiringItems(candidates: Candidate[], employees: Employee[], canDecidePay: boolean, today: Date): QueueItem[] {
  const interviewers = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayMs = midnight(today).getTime();

  const items: QueueItem[] = [];

  for (const candidate of candidates) {
    const name = `${candidate.firstName} ${candidate.lastName}`;

    if (candidate.status === 'Interview Feedback') {
      const interviewer = candidate.interviewerId ? interviewers.get(candidate.interviewerId) : undefined;
      const daysSince = candidate.interviewDate
        ? Math.round((todayMs - parseDay(candidate.interviewDate)) / DAY_MS)
        : 0;
      // Scores more than two days old are what hold a pipeline up.
      const overdue = daysSince >= 2;
      items.push({
        id: `candidate-feedback-${candidate.id}`,
        kind: 'hiring',
        name,
        what: 'Interview feedback',
        note: interviewer
          ? `${interviewer} interviewed ${daysSince > 0 ? `${daysSince} ${daysSince === 1 ? 'day' : 'days'} ago` : 'today'} and hasn't scored yet.`
          : 'Waiting on interview scores.',
        tag: overdue ? 'Overdue' : undefined,
        tone: overdue ? ('danger' as const) : undefined,
        urgent: overdue,
        primary: 'Review',
        secondary: 'Open',
        link: ['/recruitment/candidates', candidate.id],
      });
      continue;
    }

    if (candidate.status === 'Approved' && !candidate.offerAccepted && !candidate.employeeId) {
      const rating = candidate.rating;
      const step = offerStep(candidate, canDecidePay, today);
      if (!step) continue;
      items.push({
        id: `candidate-offer-${candidate.id}`,
        kind: 'hiring',
        name,
        what: step.what,
        note: `${candidate.jobTitle ?? `${candidate.level} ${String(candidate.position).toLowerCase()}`}${candidate.employmentType === 'Contract' ? ' · contract' : ''}${rating ? ` · rated ${rating} of 5` : ''}.`,
        tag: step.tag,
        tone: step.tag ? ('danger' as const) : undefined,
        urgent: !!step.tag,
        primary: step.primary,
        secondary: 'Open',
        link: ['/recruitment/candidates', candidate.id],
      });
    }
  }

  return items;
}

/** Training past its due date: someone has to chase it. */
function trainingItems(
  enrollments: Enrollment[],
  courses: Course[],
  employees: Employee[],
): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const titles = new Map(courses.map((c) => [c.id, c.title]));

  return enrollments
    .filter((enrollment) => isOverdue(enrollment))
    .map((enrollment) => ({
      id: `training-${enrollment.id}`,
      kind: 'training' as const,
      name: names.get(enrollment.employeeId) ?? `Employee #${enrollment.employeeId}`,
      what: 'Training overdue',
      note: `${titles.get(enrollment.courseId) ?? `Course #${enrollment.courseId}`}${
        enrollment.dueDate ? `, due ${formatRange(enrollment.dueDate, enrollment.dueDate)}` : ''
      }. ${enrollment.progress}% done.`,
      tag: 'Overdue',
      tone: 'danger' as const,
      urgent: true,
      primary: 'Open',
      secondary: 'View course',
      link: ['/learning/courses', enrollment.courseId],
    }));
}

function payItems(changes: SalaryChange[], employees: Employee[], today: Date): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayMs = midnight(today).getTime();
  return changes
    .filter((change) => change.status === 'Pending')
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
    .map((change) => {
      const before = previousSalary(changes, change);
      const startsIn = Math.round((parseDay(change.effectiveDate) - todayMs) / DAY_MS);
      // A change due within a week has to be decided before payroll runs.
      const soon = startsIn <= 7;
      const to = formatMoney(change.baseSalary, change.currency);
      const move = before
        ? `${formatMoney(before.baseSalary, before.currency)} → ${to}` +
          (before.currency === change.currency ? ` (${formatChange(percentChange(before.baseSalary, change.baseSalary))})` : '')
        : to;
      return {
        id: `pay-${change.id}`,
        kind: 'pay' as const,
        name: names.get(change.employeeId) ?? `Employee #${change.employeeId}`,
        what: `${change.reason} · from ${formatRange(change.effectiveDate, change.effectiveDate)}`,
        note: `${move}${change.proposedBy ? `, proposed by ${change.proposedBy}` : ''}.`,
        tag: soon ? (startsIn <= 0 ? 'Overdue' : `Starts in ${startsIn} ${startsIn === 1 ? 'day' : 'days'}`) : undefined,
        tone: soon ? (startsIn <= 0 ? ('danger' as const) : ('warning' as const)) : undefined,
        urgent: soon,
        primary: 'Review',
        secondary: 'Open',
        link: ['/compensation', change.employeeId],
      };
    });
}

/**
 * Reviews waiting on the viewer in open cycles: their own self review, a
 * review shared with them to acknowledge, and their reports' reviews to write.
 */
function reviewItems(
  { reviews, cycles }: QueuePerformance,
  employees: Employee[],
  viewer: QueueViewer,
  scope: Set<number> | null,
  today: Date,
): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayMs = midnight(today).getTime();
  const items: QueueItem[] = [];
  for (const review of reviews) {
    const cycle = cycles.find((c) => c.id === review.cycleId);
    if (cycle?.status !== 'Open') continue;
    const own = review.employeeId === viewer.employeeId;
    const name = names.get(review.employeeId) ?? `Employee #${review.employeeId}`;
    const due = (date: string) => {
      const days = Math.round((parseDay(date) - todayMs) / DAY_MS);
      return {
        days,
        tag: days < 0 ? 'Overdue' : days === 0 ? 'Due today' : days <= 7 ? `Due in ${days} ${days === 1 ? 'day' : 'days'}` : undefined,
      };
    };
    let item: Omit<QueueItem, 'id' | 'kind' | 'name' | 'link' | 'secondary'> | null = null;
    if (own && review.stage === 'Self review') {
      const { days, tag } = due(cycle.selfReviewDue);
      item = {
        what: `${cycle.name} · your self review`,
        note: `Due ${formatRange(cycle.selfReviewDue, cycle.selfReviewDue)}. Your manager writes theirs once yours is in.`,
        tag, tone: tag ? (days < 0 ? 'danger' : 'warning') : undefined, urgent: days <= 3, primary: 'Write',
      };
    } else if (own && review.stage === 'Shared') {
      item = {
        what: `${cycle.name} · shared with you`,
        note: `${review.manager?.author ?? 'Your manager'} has shared your review. Read it and acknowledge it.`,
        urgent: false, primary: 'Read',
      };
    } else if (!own && viewer.canReview && review.stage === 'Manager review' && inScope(scope, review.employeeId)) {
      const { days, tag } = due(cycle.managerReviewDue);
      item = {
        what: `${cycle.name} · review to write`,
        note: `${name.split(' ')[0]} has submitted a self review. Yours is due ${formatRange(cycle.managerReviewDue, cycle.managerReviewDue)}.`,
        tag, tone: tag ? (days < 0 ? 'danger' : 'warning') : undefined, urgent: days <= 3, primary: 'Write',
      };
    }
    if (item) {
      items.push({ ...item, id: `review-${review.id}`, kind: 'reviews', name, secondary: 'Open', link: ['/performance/reviews', review.id] });
    }
  }
  return items;
}

/**
 * Checklist tasks that fall to the viewer and are due within a week (or late),
 * one row per journey. People who run journeys see HR's tasks here; the rest
 * see their own and their reports'.
 */
function taskItems({ journeys, tasks }: QueueJourneys, employees: Employee[], viewer: QueueViewer, today: Date): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayMs = midnight(today).getTime();
  const weekOut = todayMs + 7 * DAY_MS;
  const who = { runsJourneys: !!viewer.runsJourneys, employeeId: viewer.employeeId };
  const items: QueueItem[] = [];
  for (const journey of journeys.filter((j) => j.status === 'Active')) {
    const mine = tasks
      .filter((t) => t.journeyId === journey.id && !t.doneAt && parseDay(t.dueDate) <= weekOut)
      .filter((t) => (who.runsJourneys ? t.owner === 'HR' : canDoTask(t, who, employees)))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (!mine.length) continue;
    const late = mine.filter((t) => parseDay(t.dueDate) < todayMs).length;
    const own = journey.employeeId === viewer.employeeId;
    const name = names.get(journey.employeeId) ?? `Employee #${journey.employeeId}`;
    items.push({
      id: `journey-${journey.id}`,
      kind: 'tasks',
      name,
      what: `${own ? 'Your ' + journey.kind.toLowerCase() : journey.kind} · ${mine.length} ${mine.length === 1 ? 'task' : 'tasks'} for you`,
      note: `${mine.slice(0, 2).map((t) => t.title).join('; ')}${mine.length > 2 ? '…' : ''}. First due ${formatRange(mine[0].dueDate, mine[0].dueDate)}.`,
      tag: late ? `${late} overdue` : 'Due this week',
      tone: late ? 'danger' : 'warning',
      urgent: late > 0,
      primary: 'Tick off',
      secondary: 'Open',
      link: ['/journeys', journey.id],
    });
  }
  return items;
}

/**
 * Documents that need the viewer: policies they haven't acknowledged, and
 * identity documents or certificates lapsing within 30 days (their own, or
 * anyone's for whoever files documents).
 */
function documentItems(documents: DocumentRecord[], employees: Employee[], viewer: QueueViewer, today: Date): QueueItem[] {
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const items: QueueItem[] = [];
  for (const doc of documents) {
    const companyWide = doc.employeeId === undefined || doc.employeeId === null;
    if (companyWide && doc.requiresAcknowledgement && viewer.employeeId !== undefined && !hasAcknowledged(doc, viewer.employeeId)) {
      items.push({
        id: `document-${doc.id}`, kind: 'tasks', name: 'ACME', what: `Policy to acknowledge · ${doc.title}`,
        note: `Read “${doc.title}”, then acknowledge it.`, urgent: false, primary: 'Read', secondary: 'Open', link: ['/documents'],
      });
      continue;
    }
    const days = daysToExpiry(doc, todayIso);
    const mine = doc.employeeId === viewer.employeeId || !!viewer.managesDocuments;
    if (!companyWide && mine && days !== null && days <= 30) {
      const own = doc.employeeId === viewer.employeeId;
      items.push({
        id: `document-${doc.id}`, kind: 'tasks', name: names.get(doc.employeeId!) ?? `Employee #${doc.employeeId}`,
        what: `${doc.category} · ${doc.title}`,
        note: `${days < 0 ? 'Expired' : 'Expires'} ${formatRange(doc.expiresAt!, doc.expiresAt!)}. ${own ? 'Upload the new one when you have it.' : 'Ask for a new copy.'}`,
        tag: days < 0 ? 'Expired' : `Expires in ${days} ${days === 1 ? 'day' : 'days'}`,
        tone: days < 0 ? 'danger' : 'warning', urgent: days < 7, primary: 'Open', secondary: 'Documents',
        link: ['/documents'],
      });
    }
  }
  return items;
}

/** Benefits the viewer can choose now: an open enrollment window, or their first month. */
export type QueueBenefits = { windows: EnrollmentWindow[]; elections: BenefitElection[] };

function benefitItems({ windows, elections }: QueueBenefits, employees: Employee[], viewer: QueueViewer, today: Date): QueueItem[] {
  if (viewer.employeeId === undefined) return [];
  const todayMs = midnight(today).getTime();
  const iso = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const todayIso = iso(todayMs);
  const own = elections.filter((e) => e.employeeId === viewer.employeeId);
  const window = windows.find((w) => w.opensAt <= todayIso && todayIso <= w.closesAt);
  if (window) {
    // Once they've made any choice in this window, they've been through it.
    if (own.some((e) => e.reason === window.name)) return [];
    const days = Math.round((parseDay(window.closesAt) - todayMs) / DAY_MS);
    return [{
      id: `benefits-${window.id}`, kind: 'tasks', name: 'ACME', what: `Benefits · ${window.name}`,
      note: `Review your benefits for ${formatRange(window.effectiveFrom, window.effectiveFrom)} on. Closes ${formatRange(window.closesAt, window.closesAt)}; if you do nothing, your current choices carry on.`,
      ...(days <= 3 ? { tag: days <= 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning' as const } : {}),
      urgent: false, primary: 'Review', secondary: 'Open', link: ['/benefits'],
    }];
  }
  const me = employees.find((e) => e.id === viewer.employeeId);
  if (!me?.startDate || own.length) return [];
  const until = parseDay(me.startDate) + JOINER_DAYS * DAY_MS;
  if (todayMs < parseDay(me.startDate) || todayMs > until) return [];
  const left = Math.round((until - todayMs) / DAY_MS);
  return [{
    id: 'benefits-joiner', kind: 'tasks', name: 'ACME', what: 'Benefits · choose yours',
    note: `New joiners choose their benefits in their first ${JOINER_DAYS} days. ${left} ${left === 1 ? 'day' : 'days'} left.`,
    tag: `${left} ${left === 1 ? 'day' : 'days'} left`, tone: left <= 7 ? 'warning' : undefined, urgent: left <= 7,
    primary: 'Choose', secondary: 'Open', link: ['/benefits'],
  }];
}

/** Open surveys the viewer hasn't answered yet (the API only lists the ones meant for them). */
function surveyItems(surveys: Survey[], viewer: QueueViewer, today: Date): QueueItem[] {
  if (viewer.employeeId === undefined) return [];
  const todayMs = midnight(today).getTime();
  return surveys
    .filter((s) => s.status === 'Open' && !s.responded)
    .map((survey) => {
      const days = Math.round((parseDay(survey.closesAt) - todayMs) / DAY_MS);
      return {
        id: `survey-${survey.id}`, kind: 'tasks' as const, name: 'ACME', what: `Survey · ${survey.title}`,
        note: `${survey.questions.length} questions, anonymous. Closes ${formatRange(survey.closesAt, survey.closesAt)}.`,
        ...(days <= 3 ? { tag: days <= 0 ? 'Closes today' : `Closes in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning' as const } : {}),
        urgent: false, primary: 'Answer', secondary: 'Open', link: ['/surveys', survey.id],
      };
    });
}

/**
 * The Home queue: pending time off first (it has a deadline), then hiring
 * steps that are blocking someone else. Urgent items float to the top of
 * their group.
 *
 * Each viewer sees only what their role can act on, so the queue never offers
 * an approval the API would refuse.
 */
export function buildDecisionQueue(
  requests: TimeOffRequest[],
  candidates: Candidate[],
  employees: Employee[],
  enrollments: Enrollment[] = [],
  courses: Course[] = [],
  salaryChanges: SalaryChange[] = [],
  performance: QueuePerformance = { reviews: [], cycles: [] },
  journeys: QueueJourneys = { journeys: [], tasks: [] },
  documents: DocumentRecord[] = [],
  surveys: Survey[] = [],
  benefits: QueueBenefits = { windows: [], elections: [] },
  viewer: QueueViewer = EVERYTHING,
  today = new Date(),
): QueueItem[] {
  // Approvals and training chases stop at the edge of the viewer's reporting line.
  const scope = scopeOf(employees, { orgWide: viewer.orgWide ?? true, employeeId: viewer.employeeId });
  const own = (employeeId: number) => employeeId === viewer.employeeId;
  const training = enrollments.filter(
    (e) => own(e.employeeId) || (viewer.canAssign && inScope(scope, e.employeeId)),
  );
  const items = [
    ...(viewer.canApprove
      ? timeOffItems(requests, employees, today).filter((item) => inScope(scope, item.request!.employeeId))
      : []),
    ...(viewer.canHire ? hiringItems(candidates, employees, !!viewer.canDecidePay, today) : []),
    ...(viewer.canHire ? contractItems(employees, journeys.journeys, today) : []),
    ...trainingItems(training, courses, employees),
    // Raises others proposed, for the people in HR's scope. Nobody decides their own.
    ...(viewer.canDecidePay
      ? payItems(salaryChanges.filter((c) => inScope(scope, c.employeeId) && !own(c.employeeId)), employees, today)
      : []),
    ...reviewItems(performance, employees, viewer, scope, today),
    ...taskItems(journeys, employees, viewer, today),
    ...documentItems(documents, employees, viewer, today),
    ...surveyItems(surveys, viewer, today),
    ...benefitItems(benefits, employees, viewer, today),
  ];
  return items.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

export function countByKind(
  items: QueueItem[],
): { all: number; timeoff: number; hiring: number; training: number; pay: number; reviews: number; tasks: number } {
  return {
    all: items.length,
    timeoff: items.filter((item) => item.kind === 'timeoff').length,
    hiring: items.filter((item) => item.kind === 'hiring').length,
    training: items.filter((item) => item.kind === 'training').length,
    pay: items.filter((item) => item.kind === 'pay').length,
    reviews: items.filter((item) => item.kind === 'reviews').length,
    tasks: items.filter((item) => item.kind === 'tasks').length,
  };
}
