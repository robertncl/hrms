import {
    HttpErrorResponse,
    HttpEvent,
    HttpHandlerFn,
    HttpInterceptorFn,
    HttpRequest,
    HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, mergeMap, of, throwError, timer } from 'rxjs';
import { CONFIDENTIAL_EMPLOYEE_FIELDS, Employee, PRIVATE_EMPLOYEE_FIELDS } from '../infrastructure/types/employee';
import { Enrollment } from '../infrastructure/types/course';
import { Permissions } from '../infrastructure/types/permissions';
import { LeaveType, MAX_COMMENT_LENGTH, TIME_OFF_STATUSES, TIME_OFF_TYPES, TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { employeeProblem } from '../shared/functions/employees';
import { courseProblem } from '../shared/functions/courses';
import { projectProblem } from '../shared/functions/projects';
import { inScope, reportingLine, scopeOf } from '../shared/functions/org';
import { dateRangeProblem, leaveBalances, leaveProblem, workingDays } from '../shared/functions/leave';
import { PAY_CHANGE_STATUSES, PAY_CURRENCIES, PayBand, SalaryChange } from '../infrastructure/types/compensation';
import { bandProblem, salaryChangeProblem } from '../shared/functions/pay';
import { grantProblem, sharePriceProblem } from '../shared/functions/equity';
import { Review, ReviewCycle, ReviewPart } from '../infrastructure/types/performance';
import { cycleProblem, goalProblem, managerCanWrite, reviewPartProblem, reviewStage, settleGoal } from '../shared/functions/performance';
import { StoredReview } from './demo-performance';
import { Candidate } from '../infrastructure/types/candidate';
import { Contract, EmploymentType, Job, Offer } from '../infrastructure/types/hiring';
import { candidateProblem, checksDone, extensionProblem, extensionStart, isLiveOffer, jobProblem, latestContract, nextOfferStatus, offerProblem, offerStatusOn, preStartChecks, termsOf } from '../shared/functions/hiring';
import { workEmail } from './demo-accounts';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { journeyProblem, offsetDate, taskProblem, tasksFor } from '../shared/functions/journeys';
import { AuditEntry } from '../infrastructure/types/audit';
import { appendAudit, describeChange } from './demo-audit';
import { DocumentCategory, MAX_TOTAL_DOCUMENT_BYTES, SELF_SERVICE_CATEGORIES } from '../infrastructure/types/document';
import { documentProblem, formatBytes, safeFileName } from '../shared/functions/documents';
import { StoredDocument } from './demo-documents';
import { StoredSurvey } from './demo-surveys';
import { BenefitElection, EnrollmentWindow, LIFE_EVENTS, SpecialEnrollment } from '../infrastructure/types/benefits';
import { changeWindow, electionProblem, planProblem, windowProblem } from '../shared/functions/benefits';
import { currencyFor } from '../shared/functions/pay';
import { firstOfNextMonth, isIsoDate, toIsoDate } from '../shared/functions/dates';
import { Survey } from '../infrastructure/types/survey';
import { hashPassword, sha256, verifyPassword } from './password-hash';
import { keepStoredFields } from './stored-fields';
import { answersProblem, effectiveStatus, inAudience, shuffled, surveyProblem, surveyResults } from '../shared/functions/surveys';
import {
    DEMO_ACCOUNTS,
    DEMO_DOMAIN,
    DemoAccount,
    DemoDatabase,
    LEGACY_DEMO_DOMAIN,
    StoredEnrollment,
    createDemoDatabase,
    daysFromToday,
    permissionsFor,
} from './demo-data';

const STORAGE_KEY = 'acme-people-db';
/** Changes with every save, so a tab can tell that another one has saved since. */
const REVISION_KEY = 'acme-people-db-revision';
/** Sessions the API has issued, kept apart from the data so a reset doesn't sign anyone out. */
const SESSIONS_KEY = 'acme-people-sessions';
/** How long a sign-in lasts. */
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** The most sessions kept; the oldest are dropped first. */
const MAX_SESSIONS = 50;
/** Failed sign-ins allowed for one address before it is locked for a while. */
const MAX_FAILED_SIGN_INS = 5;
const SIGN_IN_LOCK_MS = 5 * 60 * 1000;
/** Failed sign-ins, kept so that reloading the page doesn't lift a lock. */
const FAILED_SIGN_INS_KEY = 'acme-people-failed-sign-ins';
/** The most addresses tracked. */
const MAX_TRACKED_ADDRESSES = 200;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

type Collection = Exclude<keyof DemoDatabase, 'users' | 'audit-log' | 'survey-responses' | 'last-ids'>;
type Row = { id: number } & Record<string, unknown>;
type Result = { status: number; body: unknown };

const COLLECTIONS: Collection[] = [
    'employees', 'projects', 'candidates', 'time-off-requests', 'courses', 'enrollments',
    'pay-bands', 'salary-changes', 'stock-grants', 'share-prices',
    'goals', 'review-cycles', 'reviews',
    'journeys', 'journey-tasks',
    'documents',
    'surveys',
    'benefit-plans', 'enrollment-windows', 'benefit-elections', 'special-enrollments',
    'jobs', 'offers', 'contracts',
];

/** Collections of one person's pay: each row is seen only by them and whoever may see their pay. */
const PAY_RECORDS: Collection[] = ['salary-changes', 'stock-grants'];

/** Collections of one person's performance: seen by them, whoever reviews them, and HR. */
const PERFORMANCE_RECORDS: Collection[] = ['goals', 'reviews'];

/** Onboarding and offboarding: seen by the person, everyone above them, and whoever runs journeys. */
const JOURNEY_RECORDS: Collection[] = ['journeys', 'journey-tasks'];

/** New hires get every mandatory course, due this many days after they start. */
const MANDATORY_COURSE_DUE_DAYS = 30;

const ok = (body: unknown, status = 200): Result => ({ status, body });
const fail = (status: number, message: string): Result => ({ status, body: { message } });

/** How a refusal reads: "Your role can't approve time off." */
const ACTIONS: Record<Permissions, string> = {
    ViewEmployees: 'see People',
    CreateEmployee: 'add people',
    EditEmployeeGeneralDetails: 'edit people',
    EditEmployeePrivateDetails: 'change private details',
    DeleteEmployee: 'remove people',
    ApproveTimeOff: 'approve time off',
    ManageHiring: 'work on hiring',
    AssignTraining: 'assign training',
    ManageCourses: 'change the course catalog',
    OrgWideAccess: 'act outside your own team',
    ViewCompensation: "see or propose other people's pay",
    ManageCompensation: 'change pay or equity',
    ReviewPerformance: "review other people's performance",
    ManagePerformance: 'run review cycles',
    ManageJourneys: 'run onboarding and offboarding',
    ViewAuditLog: 'read the audit log',
    ManageDocuments: "file other people's documents",
    ManageSurveys: 'run surveys',
    ManageBenefits: 'run benefits enrollment',
};
const forbidden = (permission: Permissions): Result => fail(403, `Your role can't ${ACTIONS[permission]}.`);
const outsideTeam = (): Result => fail(403, 'You can only do this for people who report to you.');

type StoredSession = { email: string; expiresAt: number };

/** A token nobody can guess: 32 random bytes. It carries nothing about the account. */
const issueToken = () => `demo.${toHex(crypto.getRandomValues(new Uint8Array(32)))}`;

function bearerToken(req: HttpRequest<unknown>): string | null {
    const match = /^Bearer (demo\.[0-9a-f]{64})$/.exec(req.headers.get('Authorization') ?? '');
    return match ? match[1] : null;
}

/** Sessions are stored by a hash of their token, so storage never holds a usable token. */
const sessionKey = (token: string) => hashKey(token);
const hashKey = (value: string) => toHex(sha256(new TextEncoder().encode(value)));

function readSessions(now = Date.now()): Record<string, StoredSession> {
    try {
        const stored = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '{}') as Record<string, StoredSession>;
        return Object.fromEntries(Object.entries(stored).filter(([, s]) => typeof s?.email === 'string' && s.expiresAt > now));
    } catch {
        return {};
    }
}

function writeSessions(sessions: Record<string, StoredSession>) {
    const newestFirst = Object.entries(sessions).sort(([, a], [, b]) => b.expiresAt - a.expiresAt).slice(0, MAX_SESSIONS);
    try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(Object.fromEntries(newestFirst)));
    } catch {
        // Storage may be full or blocked; the session then lasts only until a reload.
    }
}

/** One address's run of wrong passwords. `at` is the latest. */
type FailedSignIns = { count: number; lockedUntil: number; at: number };

/**
 * The failed sign-ins that still count, from this tab and from storage: a run
 * is forgotten once a lock's length has passed since its latest attempt.
 * They are kept by a hash of the address, so storage doesn't list who tried.
 */
function recentFailures(inMemory: Record<string, FailedSignIns>, now: number): Record<string, FailedSignIns> {
    let stored: Record<string, FailedSignIns> = {};
    try {
        stored = JSON.parse(localStorage.getItem(FAILED_SIGN_INS_KEY) ?? 'null') ?? {};
    } catch {
        // Unreadable or blocked storage: this tab's own count still holds.
    }
    const recent: Record<string, FailedSignIns> = {};
    for (const [key, f] of [...Object.entries(inMemory), ...Object.entries(stored)]) {
        const counts = [f?.count, f?.lockedUntil, f?.at].every(Number.isFinite) && f.at <= now && now - f.at < SIGN_IN_LOCK_MS;
        if (counts && !(recent[key]?.at > f.at)) recent[key] = f;
    }
    return recent;
}

/** Saves the latest of them, locks before the rest so that trying other addresses can't lift one, and returns what was kept. */
function keepFailures(failures: Record<string, FailedSignIns>): Record<string, FailedSignIns> {
    const kept = Object.fromEntries(Object.entries(failures)
        .sort(([, a], [, b]) => b.lockedUntil - a.lockedUntil || b.at - a.at).slice(0, MAX_TRACKED_ADDRESSES));
    try {
        localStorage.setItem(FAILED_SIGN_INS_KEY, JSON.stringify(kept));
    } catch {
        // Storage may be full or blocked; the count then lasts only until a reload.
    }
    return kept;
}

function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** What the client is told about whoever is signed in. */
function session(account: DemoAccount) {
    const { password: _, passwordHash: __, ...user } = account;
    return { user, permissions: permissionsFor(account.role) };
}

/**
 * In-browser stand-in for the ACME People REST API, so the demo runs without a server.
 *
 * It mimics the json-server conventions the services already use
 * (`/employees`, `/employees/:id`, `?firstName_like=`) plus `/api/auth/*`,
 * and persists every change to localStorage until `reset()` is called.
 */
/** What a request is checked on when it is booked or approved. In here it always has its type. */
type LeaveBooking = Pick<TimeOffRequest, 'employeeId' | 'startDate' | 'endDate'> & { type: LeaveType; id?: number };

/** What decides how much leave a request uses. */
const LEAVE_COST_FIELDS = ['employeeId', 'type', 'startDate', 'endDate'] as const;

@Injectable({ providedIn: 'root' })
export class DemoBackend {
    /** Simulated network latency, so loading states are visible. */
    latency = 250;
    /** The save this tab's copy of the data came from. */
    private revision = readRevision();
    private db = this.load();
    /** Failed sign-ins by address, so a password can't be guessed by trying them all. */
    private failedSignIns: Record<string, FailedSignIns> = {};
    /** Set when a request changes the data, so reads don't rewrite the whole store. */
    private changed = false;
    /**
     * Worked out once per request rather than once per row: who an account may
     * act for, and who is away today. Cleared as each request starts; a request
     * that changes reporting lines doesn't read scope after making the change.
     */
    private readonly memo = new Map<string, unknown>();

    /** Returns a response for API requests, or null to let the request through. */
    handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> | null {
        this.memo.clear();
        this.catchUp();
        const url = new URL(req.urlWithParams, 'http://demo.invalid');
        const [first, second, third, ...rest] = url.pathname.split('/').filter(Boolean);

        let result: Result;
        if (first === 'api' && second === 'auth' && third && rest.length === 0) {
            // Who was signed in, read before a sign-out ends the session.
            const actor = this.signedIn(req);
            result = this.auth(third, req);
            this.auditAuth(third, req, result, actor);
        } else if (first === 'leave-balances' && !second) {
            result = this.balances(req, url.searchParams);
        } else if (first === 'candidates' && second && third === 'hire' && rest.length === 0) {
            result = this.hire(req, Number(second));
        } else if (first === 'audit-log' && !second) {
            result = this.auditLog(req, url.searchParams);
        } else if (first === 'documents' && second && third === 'content' && rest.length === 0) {
            result = this.documentContent(req, Number(second));
        } else if (first === 'surveys' && second && third === 'responses' && rest.length === 0) {
            result = this.respond(req, Number(second));
        } else if (first === 'surveys' && second && third === 'results' && rest.length === 0) {
            result = this.results(req, Number(second));
        } else if (COLLECTIONS.includes(first as Collection) && !third) {
            const collection = first as Collection;
            const rows = this.db[collection] as unknown as Row[];
            const before = second === undefined ? undefined : rows.find(row => row.id === Number(second));
            const snapshot = before ? structuredClone(before) : undefined;
            result = this.rest(collection, second, req, url.searchParams);
            this.auditRest(collection, req, snapshot, result);
        } else {
            return null;
        }
        // A read or a refusal leaves the data as it was (bar an audit entry, which
        // sets `changed`), so it needn't re-serialise everything, documents included.
        if (this.changed || (req.method !== 'GET' && result.status < 400)) {
            this.save();
        }
        this.changed = false;

        return timer(this.latency).pipe(
            mergeMap(() =>
                result.status < 400
                    ? of(new HttpResponse({ status: result.status, body: result.body, url: req.url }))
                    : throwError(() => new HttpErrorResponse({
                        status: result.status,
                        error: result.body,
                        url: req.url,
                    })),
            ),
        );
    }

    /** Writes one entry, stamped now and with who did it. */
    private audit(account: Pick<DemoAccount, 'name' | 'email' | 'role'> | undefined, entry: Omit<AuditEntry, 'id' | 'at' | 'actor' | 'actorEmail' | 'actorRole'>) {
        this.changed = true;
        this.db['audit-log'] = appendAudit(this.db['audit-log'], {
            at: new Date().toISOString(),
            actor: account?.name ?? 'Unknown',
            ...(account?.email ? { actorEmail: account.email } : {}),
            ...(account?.role ? { actorRole: account.role } : {}),
            ...entry,
        });
    }

    /** Every change that went through, and every refusal; reads and invalid input aren't logged. */
    private auditRest(collection: Collection, req: HttpRequest<unknown>, before: Row | undefined, result: Result) {
        if (req.method === 'GET') return;
        const account = this.signedIn(req);
        if (!account) return;
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (result.status === 403) {
            const employeeId = typeof before?.['employeeId'] === 'number' ? before['employeeId'] as number
                : collection === 'employees' && before ? before.id
                : typeof body['employeeId'] === 'number' ? body['employeeId'] as number : undefined;
            this.audit(account, {
                action: 'Refused', entity: collection, ...(before ? { entityId: before.id } : {}),
                ...(employeeId !== undefined ? { employeeId } : {}),
                summary: `Refused: ${(result.body as { message?: string })?.message ?? 'not allowed'}`,
            });
            return;
        }
        if (result.status >= 400) return;
        const rows = this.db[collection] as unknown as Row[];
        const createdId = (result.body as { id?: number } | undefined)?.id;
        const after = req.method === 'DELETE' ? undefined
            : rows.find(row => row.id === (req.method === 'POST' ? createdId : before?.id));
        const entry = describeChange(collection, req.method, before, after, this.db.employees);
        if (entry) this.audit(account, entry);
    }

    /** Sign-ins, failed sign-ins, sign-outs and new accounts. Passwords are never logged. */
    private auditAuth(action: string, req: HttpRequest<unknown>, result: Result, actor: DemoAccount | undefined) {
        if (action === 'login') {
            const email = String((req.body as { email?: unknown })?.email ?? '').trim().toLowerCase().slice(0, 120);
            if (result.status < 400) {
                this.audit(this.account(email), { action: 'Signed in', entity: 'session', summary: 'Signed in' });
            } else if (result.status !== 429) {
                // Tries at an address that is already locked aren't logged: the entry that locked it says so.
                const locked = this.failedSignIns[hashKey(email)]?.lockedUntil > Date.now();
                this.audit({ name: email || 'Unknown', email, role: '' as DemoAccount['role'] }, {
                    action: 'Sign-in failed', entity: 'session',
                    summary: `Failed sign-in for ${email || 'an empty address'}${locked ? '. Locked for five minutes' : ''}`,
                });
            }
        } else if (action === 'logout' && result.status < 400) {
            if (actor) this.audit(actor, { action: 'Signed out', entity: 'session', summary: 'Signed out' });
        } else if (action === 'register' && result.status < 400) {
            const email = String((req.body as { email?: unknown })?.email ?? '').trim().toLowerCase();
            this.audit(this.account(email), { action: 'Registered', entity: 'session', summary: `Registered ${email}` });
        }
    }

    /**
     * GET /audit-log?q=&entity=&action=&employeeId=&from=&to=&limit=&offset=
     * Newest first, for whoever may read it. There is no way to change or
     * remove an entry.
     */
    private auditLog(req: HttpRequest<unknown>, query: URLSearchParams): Result {
        const account = this.signedIn(req);
        if (!account) return fail(401, 'Your session has ended. Sign in again.');
        if (req.method !== 'GET') return fail(405, 'The audit log is read-only.');
        if (!permissionsFor(account.role).ViewAuditLog) return forbidden('ViewAuditLog');
        const q = (query.get('q') ?? '').trim().toLowerCase();
        const entity = query.get('entity');
        const action = query.get('action');
        const employeeId = query.get('employeeId');
        const from = query.get('from');
        const to = query.get('to');
        const matching = this.db['audit-log'].filter(e =>
            (!q || `${e.actor} ${e.actorEmail ?? ''} ${e.summary}`.toLowerCase().includes(q))
            && (!entity || e.entity === entity)
            && (!action || e.action === action)
            && (!employeeId || e.employeeId === Number(employeeId))
            // `at` is in UTC; the dates picked, and the times shown, are the reader's own.
            && (!from || toIsoDate(new Date(e.at)) >= from)
            && (!to || toIsoDate(new Date(e.at)) <= to));
        const limit = Math.min(Math.max(Number(query.get('limit')) || 50, 1), 500);
        const offset = Math.max(Number(query.get('offset')) || 0, 0);
        const newestFirst = [...matching].reverse();
        return ok({ total: matching.length, entries: newestFirst.slice(offset, offset + limit) });
    }

    /** Restores the original seed data. */
    reset() {
        this.db = createDemoDatabase();
        this.save();
    }

    private auth(action: string, req: HttpRequest<unknown>): Result {
        if (action === 'session') {
            if (req.method !== 'GET') {
                return fail(405, 'Method not allowed');
            }
            const account = this.signedIn(req);
            return account ? ok(session(account)) : fail(401, 'Your session has ended. Sign in again.');
        }
        if (req.method !== 'POST') {
            return fail(405, 'Method not allowed');
        }
        const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
        const email = typeof body.email === 'string' ? body.email : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const normalizedEmail = email.trim().toLowerCase();

        switch (action) {
            case 'login': {
                const now = Date.now();
                const failures = recentFailures(this.failedSignIns, now);
                const key = hashKey(normalizedEmail);
                if (failures[key]?.lockedUntil > now) {
                    return fail(429, 'Too many failed sign-ins for this address. Wait a few minutes and try again.');
                }
                const account = this.account(normalizedEmail);
                if (account && passwordMatches(account, password)) {
                    delete failures[key];
                    this.failedSignIns = keepFailures(failures);
                    const token = issueToken();
                    writeSessions({ ...readSessions(now), [sessionKey(token)]: { email: account.email, expiresAt: now + SESSION_TTL_MS } });
                    return ok({ token, ...session(account) });
                }
                const count = (failures[key]?.count ?? 0) + 1;
                const locks = count >= MAX_FAILED_SIGN_INS;
                failures[key] = { count: locks ? 0 : count, lockedUntil: locks ? now + SIGN_IN_LOCK_MS : 0, at: now };
                this.failedSignIns = keepFailures(failures);
                if (!account && normalizedEmail.endsWith(`@${LEGACY_DEMO_DOMAIN}`)) {
                    const [name] = normalizedEmail.split('@');
                    const suggestion = DEMO_ACCOUNTS.find(a => a.email === `${name}@${DEMO_DOMAIN}`)?.email ?? DEMO_ACCOUNTS[0].email;
                    return fail(401, `The demo accounts moved to @${DEMO_DOMAIN}. Try ${suggestion} with the password ${DEMO_ACCOUNTS[0].password}.`);
                }
                return fail(401, 'Invalid email or password');
            }
            case 'logout': {
                // The token stops working at once, wherever a copy of it is.
                const token = bearerToken(req);
                if (token) {
                    const sessions = readSessions();
                    delete sessions[sessionKey(token)];
                    writeSessions(sessions);
                }
                return ok({});
            }
            case 'register': {
                if (!normalizedEmail || !password) {
                    return fail(400, 'Email and password are required');
                }
                if (normalizedEmail.length > 120 || !EMAIL_PATTERN.test(normalizedEmail)) {
                    return fail(422, 'Enter an email address like name@example.com.');
                }
                if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
                    return fail(422, `Choose a password of ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
                }
                if (this.account(normalizedEmail)) {
                    return fail(409, 'An account with this email already exists');
                }
                // Self-registered accounts can try everything.
                this.db.users.push({
                    name: normalizedEmail.split('@')[0],
                    email: normalizedEmail,
                    role: 'HR Administrator',
                    passwordHash: hashPassword(password),
                });
                return ok({}, 201);
            }
            default:
                return fail(404, 'Not found');
        }
    }

    /** A built-in demo account (always current, from code) or a registered one. */
    private account(email: string): DemoAccount | undefined {
        const normalized = email.trim().toLowerCase();
        return DEMO_ACCOUNTS.find(a => a.email === normalized)
            ?? this.db.users.find(u => u.email.toLowerCase() === normalized);
    }

    /** Whose session `req` carries: only a token this API issued, still unexpired and not signed out. */
    private signedIn(req: HttpRequest<unknown>): DemoAccount | undefined {
        const token = bearerToken(req);
        const email = token ? readSessions()[sessionKey(token)]?.email : undefined;
        return email ? this.account(email) : undefined;
    }

    /**
     * The API's half of the permission model: the UI hides what a role can't
     * do, and this refuses it anyway, so the two can't drift apart unnoticed.
     */
    private authorize(account: DemoAccount, collection: Collection, method: string, row: Row | undefined, body: Record<string, unknown>): Result | null {
        const permissions = permissionsFor(account.role);
        const need = (permission: Permissions) => (permissions[permission] ? null : forbidden(permission));
        const own = (employeeId: unknown) => account.employeeId !== undefined && employeeId === account.employeeId;
        // A permission says what you may do; scope says for whom. Without
        // OrgWideAccess that is your own reporting line, never yourself.
        const scope = this.scope(account);
        const within = (employeeId: unknown) => scope === null || (typeof employeeId === 'number' && scope.has(employeeId));
        // New rows name their person in the body; existing ones already have one.
        const subject = method === 'POST' ? body['employeeId'] : row?.['employeeId'];
        // Handing an existing row to somebody else needs that person in scope too.
        const moved = method !== 'POST' && 'employeeId' in body && body['employeeId'] !== subject;
        const covered = () => (within(subject) && (!moved || within(body['employeeId'])) ? null : outsideTeam());

        switch (collection) {
            case 'employees': {
                if (method === 'GET') return need('ViewEmployees');
                if (method === 'POST') return need('CreateEmployee');
                if (method === 'DELETE') return need('DeleteEmployee');
                // A PUT replaces the whole record, so leaving a private field out clears it.
                const changesPrivate = PRIVATE_EMPLOYEE_FIELDS.some(field =>
                    (method === 'PUT' || field in body) && body[field] !== row?.[field]);
                return need('EditEmployeeGeneralDetails')
                    ?? (within(row?.id) ? null : outsideTeam())
                    ?? (changesPrivate ? need('EditEmployeePrivateDetails') : null);
            }
            case 'time-off-requests':
                if (method === 'GET') return null;
                // Everyone manages their own requests: they book them, and
                // withdraw them while they are still pending.
                if (method === 'POST' && own(body['employeeId'])) return null;
                if (method === 'DELETE' && row && own(row['employeeId']) && row['status'] === 'Pending') return null;
                return need('ApproveTimeOff') ?? covered();
            case 'candidates':
            case 'jobs':
                return need('ManageHiring');
            case 'offers':
                if (method === 'PUT' || method === 'DELETE') return fail(405, 'Withdraw an offer instead: what was offered is kept.');
                // PATCH: approving and returning are for HR (see updateOffer).
                return need('ManageHiring');
            case 'contracts':
                // Reads are filtered row by row (see seesContract).
                if (method === 'GET') return null;
                if (method !== 'POST') return fail(405, 'Extend a contract with a new one: earlier terms are kept.');
                return need('ManageCompensation') ?? covered();
            case 'courses':
                return method === 'GET' ? null : need('ManageCourses');
            case 'enrollments': {
                if (method === 'GET') return null;
                // Learners can record their own progress, and nothing else.
                const onlyProgress = Object.keys(body).every(key => key === 'completedModules');
                if ((method === 'PATCH') && row && own(row['employeeId']) && onlyProgress) return null;
                return need('AssignTraining') ?? covered();
            }
            case 'projects':
                // Everyone sees the projects; changing them (or who is on them)
                // reaches across teams, so it is for HR.
                return method === 'GET' ? null : need('EditEmployeeGeneralDetails') ?? need('OrgWideAccess');
            case 'pay-bands':
            case 'share-prices':
                // Bands and the share price are open to everyone: pay transparency.
                return method === 'GET' ? null : need('ManageCompensation');
            case 'salary-changes': {
                // Reads are filtered row by row (see seesPay).
                if (method === 'GET') return null;
                if (permissions.ManageCompensation) return covered();
                // A lead proposes changes for their reports, and can withdraw a
                // proposal while it is still waiting. HR decides.
                const proposing = method === 'POST';
                const withdrawing = method === 'DELETE' && row?.['status'] === 'Pending';
                if (proposing || withdrawing) return need('ViewCompensation') ?? covered();
                // Refused the same way whether the record is theirs to see, someone else's or missing.
                if (method === 'DELETE') return need('ViewCompensation') ?? covered() ?? forbidden('ManageCompensation');
                return forbidden('ManageCompensation');
            }
            case 'stock-grants':
                return method === 'GET' ? null : need('ManageCompensation') ?? covered();
            case 'goals':
                // Reads are filtered row by row (see seesPerformance).
                if (method === 'GET') return null;
                // Everyone keeps their own goals; reviewers keep their reports'.
                if (own(subject) && (!moved || own(body['employeeId']))) return null;
                return need('ReviewPerformance') ?? covered();
            case 'review-cycles':
                return method === 'GET' ? null : need('ManagePerformance');
            case 'reviews':
                if (method === 'GET') return null;
                if (method === 'POST') return fail(405, 'Reviews are created when a cycle starts.');
                if (method === 'DELETE') return need('ManagePerformance');
                if (method === 'PUT') return fail(405, 'Change a review one step at a time, with PATCH.');
                // PATCH: who may do what depends on the step (see updateReview).
                return null;
            case 'journeys':
                return method === 'GET' ? null : need('ManageJourneys');
            case 'documents': {
                // Reads are filtered row by row (see seesDocument).
                if (method === 'GET') return null;
                if (method === 'PUT') return fail(405, 'Upload a new document instead of replacing one.');
                // PATCH acknowledges a policy (see acknowledgeDocument).
                if (method === 'PATCH') return null;
                if (permissions.ManageDocuments) return null;
                if (method === 'DELETE') {
                    return row && own(row['uploadedById']) ? null : forbidden('ManageDocuments');
                }
                // POST: people file their own identity documents and certificates.
                const selfService = own(body['employeeId']) && SELF_SERVICE_CATEGORIES.includes(body['category'] as DocumentCategory);
                return selfService ? null : fail(403, 'Only HR files contracts, payslips and policies, or documents for someone else.');
            }
            case 'surveys':
                // Reads are filtered row by row (see seesSurvey); answering has its own route.
                return method === 'GET' ? null : need('ManageSurveys');
            case 'benefit-plans':
            case 'enrollment-windows':
                // Everyone can see what is on offer and when they can choose.
                return method === 'GET' ? null : need('ManageBenefits');
            case 'special-enrollments':
                // Reads are filtered row by row: your own, or everyone's for HR.
                return method === 'GET' ? null : need('ManageBenefits');
            case 'benefit-elections':
                if (method === 'GET') return null;
                // Choices are history: a change is a new choice, never an edit.
                if (method === 'PATCH' || method === 'PUT') return fail(405, 'Make a new choice instead: earlier ones are kept as history.');
                if (method === 'DELETE') return need('ManageBenefits');
                // POST: your own choices (when your window is open, see validateElection), or anyone's for HR.
                return own(body['employeeId']) ? null : need('ManageBenefits');
            case 'journey-tasks':
                if (method === 'GET') return null;
                if (method === 'PUT') return fail(405, 'Change a task with PATCH.');
                // PATCH: ticking a task falls to its owner (see updateTask).
                return method === 'PATCH' ? null : need('ManageJourneys');
        }
    }

    /** Whether `employeeId` is somewhere below `account` in the reporting line. */
    private manages(account: DemoAccount, employeeId: unknown): boolean {
        return account.employeeId !== undefined && typeof employeeId === 'number'
            && reportingLine(this.db.employees, account.employeeId).has(employeeId);
    }

    private seesJourney(account: DemoAccount, employeeId: unknown): boolean {
        return permissionsFor(account.role).ManageJourneys
            || (account.employeeId !== undefined && employeeId === account.employeeId)
            || this.manages(account, employeeId);
    }

    /** Whether `account` may see `employeeId`'s goals and reviews: their own, or anyone in scope who reviews. */
    private seesPerformance(account: DemoAccount, employeeId: unknown): boolean {
        if (account.employeeId !== undefined && employeeId === account.employeeId) return true;
        const permissions = permissionsFor(account.role);
        return (permissions.ReviewPerformance || permissions.ManagePerformance)
            && typeof employeeId === 'number' && inScope(this.scope(account), employeeId);
    }

    private seesRow(account: DemoAccount, collection: Collection, row: Row): boolean {
        if (PAY_RECORDS.includes(collection)) return this.seesPay(account, row['employeeId']);
        if (PERFORMANCE_RECORDS.includes(collection)) return this.seesPerformance(account, row['employeeId']);
        if (JOURNEY_RECORDS.includes(collection)) return this.seesJourney(account, row['employeeId']);
        if (collection === 'documents') return this.seesDocument(account, row);
        if (collection === 'contracts') return this.seesContract(account, row['employeeId']);
        if (collection === 'offers') {
            // Once they join, an offer is somebody's pay, and only seen by whoever may see that.
            return row['employeeId'] === undefined || this.seesPay(account, row['employeeId']);
        }
        if (collection === 'surveys') return this.seesSurvey(account, row as unknown as StoredSurvey);
        if (collection === 'enrollments') return this.seesTraining(account, row['employeeId']);
        if (collection === 'benefit-elections' || collection === 'special-enrollments') {
            return row['employeeId'] === account.employeeId || permissionsFor(account.role).ManageBenefits;
        }
        if (collection === 'time-off-requests') {
            // Who is away (or asking to be) is shared for planning; a declined request isn't.
            return row['status'] !== 'Rejected' || this.decidesLeave(account, row['employeeId']);
        }
        return true;
    }

    /** Whether `account` sees all of `employeeId`'s time off: their own, or as someone who approves it. */
    private decidesLeave(account: DemoAccount, employeeId: unknown): boolean {
        if (account.employeeId !== undefined && employeeId === account.employeeId) return true;
        return permissionsFor(account.role).ApproveTimeOff
            && typeof employeeId === 'number' && inScope(this.scope(account), employeeId);
    }

    /** Whether `account` sees `employeeId`'s training: their own, or anyone in scope they assign it to. */
    private seesTraining(account: DemoAccount, employeeId: unknown): boolean {
        if (account.employeeId !== undefined && employeeId === account.employeeId) return true;
        return permissionsFor(account.role).AssignTraining
            && typeof employeeId === 'number' && inScope(this.scope(account), employeeId);
    }

    /** HR sees every survey; everyone else the ones opened for them. */
    private seesSurvey(account: DemoAccount, survey: StoredSurvey): boolean {
        if (permissionsFor(account.role).ManageSurveys) return true;
        const department = this.db.employees.find(e => e.id === account.employeeId)?.department;
        return survey.status !== 'Draft' && inAudience(survey, department);
    }

    /** Everyone a survey is for: the whole directory, or one department. */
    private audienceOf(survey: Pick<Survey, 'audience'>): number {
        return this.db.employees.filter(e => inAudience(survey, e.department)).length;
    }

    /**
     * POST /surveys/:id/responses with { answers }. Stored without who gave
     * them or when; only the fact that this person has answered is kept, so
     * they can't answer twice and the response rate can be counted.
     */
    private respond(req: HttpRequest<unknown>, id: number): Result {
        const account = this.signedIn(req);
        if (!account) return fail(401, 'Your session has ended. Sign in again.');
        if (req.method !== 'POST') return fail(405, 'Method not allowed');
        const survey = this.db.surveys.find(s => s.id === id);
        if (!survey || !this.seesSurvey(account, survey)) return fail(404, `No survey with id ${id}`);
        if (account.employeeId === undefined) return fail(403, 'Only people in the directory answer surveys.');
        const person = this.db.employees.find(e => e.id === account.employeeId);
        if (!inAudience(survey, person?.department)) return fail(403, "This survey isn't for your team.");
        if (effectiveStatus(survey, daysFromToday(0)) !== 'Open') return fail(409, 'This survey is closed.');
        if (survey.respondents.includes(account.employeeId)) return fail(409, "You've already answered this survey.");
        const answers = (req.body as { answers?: unknown } | null)?.answers;
        const problem = answersProblem(survey.questions, answers);
        if (problem) return fail(422, problem);
        // Keep only real answers: trimmed comments, nothing empty.
        const kept: Record<string, number | string> = {};
        for (const [key, value] of Object.entries(answers as Record<string, number | string>)) {
            if (typeof value === 'string') {
                if (value.trim()) kept[key] = value.trim();
            } else {
                kept[key] = value;
            }
        }
        // Shuffled and renumbered each time: in the order they arrived, the
        // answers would line up with the audit log's list of who answered when.
        this.db['survey-responses'] = shuffled([...this.db['survey-responses'], {
            id: 0, surveyId: survey.id, answers: kept,
            ...(person?.department ? { department: person.department } : {}),
        }]).map((response, i) => ({ ...response, id: i + 1 }));
        survey.respondents = [...survey.respondents, account.employeeId].sort((a, b) => a - b);
        // The log says who answered, which isn't secret; it never says what.
        this.audit(account, { action: 'Updated', entity: 'surveys', entityId: survey.id, summary: `Answered survey “${survey.title}”` });
        return ok({ responded: true }, 201);
    }

    /**
     * GET /surveys/:id/results: totals only, never anyone's answers. HR sees
     * them at any time, with comments; everyone it was for sees the scores
     * once it closes. Groups under the anonymity threshold are left out.
     */
    private results(req: HttpRequest<unknown>, id: number): Result {
        const account = this.signedIn(req);
        if (!account) return fail(401, 'Your session has ended. Sign in again.');
        if (req.method !== 'GET') return fail(405, 'Method not allowed');
        const survey = this.db.surveys.find(s => s.id === id);
        if (!survey || !this.seesSurvey(account, survey)) return fail(404, `No survey with id ${id}`);
        const manages = permissionsFor(account.role).ManageSurveys;
        if (!manages && effectiveStatus(survey, daysFromToday(0)) !== 'Closed') {
            return fail(403, 'Results are shared once the survey closes.');
        }
        const responses = this.db['survey-responses'].filter(r => r.surveyId === survey.id);
        return ok(surveyResults(survey, responses, this.audienceOf(survey), manages, shuffled));
    }

    /** Company-wide documents are for everyone; anyone else's are for them and HR only. */
    private seesDocument(account: DemoAccount, row: Row): boolean {
        if (row['employeeId'] === undefined || row['employeeId'] === null) return true;
        return row['employeeId'] === account.employeeId || permissionsFor(account.role).ManageDocuments;
    }

    /** GET /documents/:id/content: the file itself, for whoever may see the document. Reading a personal one is logged. */
    private documentContent(req: HttpRequest<unknown>, id: number): Result {
        const account = this.signedIn(req);
        if (!account) return fail(401, 'Your session has ended. Sign in again.');
        if (req.method !== 'GET') return fail(405, 'Method not allowed');
        const doc = this.db.documents.find(d => d.id === id);
        if (!doc || !this.seesDocument(account, doc as unknown as Row)) return fail(404, `No document with id ${id}`);
        if (doc.employeeId !== undefined) {
            const person = this.db.employees.find(e => e.id === doc.employeeId);
            this.audit(account, {
                action: 'Downloaded', entity: 'documents', entityId: doc.id, employeeId: doc.employeeId,
                summary: `Downloaded document “${doc.title}”${person ? ` for ${person.firstName} ${person.lastName}` : ''}`,
            });
        }
        return ok({ content: doc.content, fileName: doc.fileName, mimeType: doc.mimeType });
    }

    /** PATCH /documents/:id with { acknowledge: true }: the one change people make to a document. */
    private acknowledgeDocument(account: DemoAccount, doc: StoredDocument, body: Record<string, unknown>): Result {
        if (Object.keys(body).length !== 1 || body['acknowledge'] !== true) {
            return fail(400, 'Documents only change by being acknowledged. Upload a new one to replace it.');
        }
        if (!doc.requiresAcknowledgement) return fail(409, "This document doesn't need acknowledging.");
        if (account.employeeId === undefined) return fail(403, 'Only people in the directory acknowledge policies.');
        const acknowledgements = doc.acknowledgements ?? [];
        if (acknowledgements.some(a => a.employeeId === account.employeeId)) return fail(409, "You've already acknowledged this.");
        doc.acknowledgements = [...acknowledgements, { employeeId: account.employeeId, at: daysFromToday(0) }];
        return ok(this.view('documents', doc as unknown as Row, account));
    }

    /** Whether `account` may see `employeeId`'s pay and equity: their own, or anyone in scope with ViewCompensation. */
    private seesPay(account: DemoAccount, employeeId: unknown): boolean {
        if (account.employeeId !== undefined && employeeId === account.employeeId) return true;
        const permissions = permissionsFor(account.role);
        return (permissions.ViewCompensation || permissions.ManageCompensation)
            && typeof employeeId === 'number' && inScope(this.scope(account), employeeId);
    }

    private scope(account: DemoAccount): Set<number> | null {
        return this.memoized(`scope:${account.email}`, () => scopeOf(this.db.employees, {
            orgWide: permissionsFor(account.role).OrgWideAccess,
            employeeId: account.employeeId,
        }));
    }

    private memoized<T>(key: string, compute: () => T): T {
        if (!this.memo.has(key)) this.memo.set(key, compute());
        return this.memo.get(key) as T;
    }

    /** Everyone on approved leave today. */
    private awayToday(): Set<number> {
        return this.memoized('away', () => {
            const today = daysFromToday(0);
            return new Set(this.db['time-off-requests']
                .filter(r => r.status === 'Approved' && r.startDate <= today && today <= r.endDate)
                .map(r => r.employeeId));
        });
    }

    /**
     * GET /leave-balances?employeeId=&year= — what each person has left to
     * book. People see their own; approvers also see the people in their scope.
     */
    private balances(req: HttpRequest<unknown>, query: URLSearchParams): Result {
        const account = this.signedIn(req);
        if (!account) {
            return fail(401, 'Your session has ended. Sign in again.');
        }
        if (req.method !== 'GET') {
            return fail(405, 'Method not allowed');
        }
        const scope = permissionsFor(account.role).ApproveTimeOff ? this.scope(account) : new Set<number>();
        const visible = (id: number) => id === account.employeeId || inScope(scope, id);
        const year = Number(query.get('year')) || new Date().getFullYear();
        const requested = query.get('employeeId');

        if (requested !== null && !visible(Number(requested))) {
            return fail(403, 'You can only see leave balances for yourself and the people who report to you.');
        }
        const people = this.db.employees.filter(e => (requested === null ? visible(e.id) : e.id === Number(requested)));
        return ok(people.flatMap(person => leaveBalances({ ...person, employmentType: this.employmentTypeOf(person.id) }, this.db['time-off-requests'], year)));
    }

    /**
     * Leave has to fit the person's balance, both when it is booked and when
     * it is approved. A request that costs no working days can't be booked,
     * but one already on file can still be approved: it uses nothing.
     */
    private leaveRefusal(
        request: LeaveBooking,
        approving = false,
    ): Result | null {
        const person = this.db.employees.find(e => e.id === request.employeeId);
        if (!person) {
            return fail(400, 'Unknown employee');
        }
        const shape = this.timeOffShapeRefusal(request);
        if (shape) {
            return shape;
        }
        if (approving && workingDays(request.startDate, request.endDate, person.location) === 0) {
            return null;
        }
        const problem = leaveProblem({ ...person, employmentType: this.employmentTypeOf(person.id) }, this.db['time-off-requests'], request);
        return problem ? fail(422, problem) : null;
    }

    /**
     * Whether a request makes sense at all, whatever its balance: a known
     * type and status, a comment of a sensible length, and real dates no more
     * than a year apart.
     */
    private timeOffShapeRefusal(request: Partial<Record<keyof TimeOffRequest, unknown>>): Result | null {
        if (!TIME_OFF_TYPES.includes(request.type as LeaveType)) {
            return fail(400, 'Unknown type of leave');
        }
        if (request.status !== undefined && !TIME_OFF_STATUSES.includes(request.status as TimeOffRequest['status'])) {
            return fail(400, 'Unknown status');
        }
        const comment = request.comment ?? '';
        if (typeof comment !== 'string' || comment.length > MAX_COMMENT_LENGTH) {
            return fail(422, `Keep the comment under ${MAX_COMMENT_LENGTH} characters.`);
        }
        const range = dateRangeProblem(request.startDate, request.endDate);
        return range ? fail(422, range) : null;
    }

    private rest(collection: Collection, idSegment: string | undefined, req: HttpRequest<unknown>, query: URLSearchParams): Result {
        const rows = this.db[collection] as unknown as Row[];
        const id = idSegment === undefined ? undefined : Number(idSegment);
        const index = id === undefined ? -1 : rows.findIndex(row => row.id === id);
        const body = (req.body ?? {}) as Record<string, unknown>;

        const account = this.signedIn(req);
        if (!account) {
            return fail(401, 'Your session has ended. Sign in again.');
        }
        const refusal = this.authorize(account, collection, req.method, index === -1 ? undefined : rows[index], body);
        if (refusal) {
            return refusal;
        }

        if (id === undefined) {
            switch (req.method) {
                case 'GET':
                    // Filter what the caller may see, so a filter can't probe hidden fields.
                    return ok(rows
                        .filter(row => this.seesRow(account, collection, row))
                        .map(row => this.view(collection, row, account))
                        .filter(row => matches(row as Row, query)));
                case 'POST': {
                    if (collection === 'jobs') return this.addJob(body, account);
                    if (collection === 'candidates') return this.addCandidate(body, account);
                    if (collection === 'offers') return this.writeOffer(body, account);
                    if (collection === 'contracts') return this.extendContract(body, account);
                    const created = {
                        ...defaultsFor(collection),
                        ...body,
                        // Booking and deciding are separate steps: nobody books leave already approved.
                        ...(collection === 'time-off-requests' ? { status: 'Pending' } : {}),
                        ...(collection === 'salary-changes' ? this.newSalaryChangeStamp(account) : {}),
                        ...(collection === 'goals' ? { updatedBy: account.name, updatedAt: daysFromToday(0) } : {}),
                        ...(collection === 'review-cycles' ? { status: 'Open', startedAt: daysFromToday(0) } : {}),
                        ...(collection === 'journeys' ? { status: 'Active', startedBy: account.name, startedAt: daysFromToday(0) } : {}),
                        // A task belongs to its journey's person, whatever the body says.
                        ...(collection === 'journey-tasks'
                            ? { employeeId: this.db.journeys.find(j => j.id === body['journeyId'])?.employeeId, doneAt: undefined, doneBy: undefined }
                            : {}),
                        ...(collection === 'documents' ? this.documentStamp(account, body) : {}),
                        ...(collection === 'surveys' ? { status: 'Draft', createdBy: account.name, respondents: [], openedAt: undefined, closedAt: undefined } : {}),
                        ...(collection === 'special-enrollments' ? { grantedBy: account.name, grantedAt: daysFromToday(0) } : {}),
                        // Never an id somebody else had: accounts, the audit log and
                        // reporting lines would take the newcomer for them.
                        id: this.newId(collection),
                    } as Row;
                    for (const key of Object.keys(created)) {
                        if (created[key] === undefined) delete created[key];
                    }
                    keepStoredFields(collection, created);
                    if (collection === 'goals') Object.assign(created, settleGoal(created as unknown as { progress: number; status: 'Done' }));
                    const rejection = this.validateCreate(collection, body) ?? this.validateEmployee(collection, created)
                        ?? this.validateCatalog(collection, created)
                        ?? this.validatePay(collection, created)
                        ?? this.validatePerformance(collection, created) ?? this.validateJourney(collection, created)
                        ?? this.validateDocument(collection, created)
                        ?? this.validateSurvey(created)
                        ?? this.validateBenefits(collection, created, account)
                        ?? this.validateEmployment(collection, created);
                    if (rejection) {
                        return rejection;
                    }
                    rows.push(this.normalize(collection, created));
                    if (collection === 'employees') {
                        this.enrollInMandatoryCourses(created.id);
                        this.startOnboarding(created as unknown as Employee, account);
                    }
                    if (collection === 'journeys') {
                        this.addTasks(created as unknown as Journey);
                    }
                    if (collection === 'review-cycles') {
                        this.startCycle(created as unknown as ReviewCycle);
                    }
                    return ok(this.view(collection, rows[rows.length - 1], account), 201);
                }
                default:
                    return fail(405, 'Method not allowed');
            }
        }

        // Someone else's pay or review is as good as missing: don't confirm it exists.
        if (index === -1 || !this.seesRow(account, collection, rows[index])) {
            return fail(404, `No ${collection} record with id ${idSegment}`);
        }

        switch (req.method) {
            case 'GET':
                return ok(this.view(collection, rows[index], account));
            case 'PATCH':
            case 'PUT': {
                if (collection === 'reviews') {
                    return this.updateReview(account, rows[index] as unknown as StoredReview & Row, body);
                }
                if (collection === 'journey-tasks') {
                    return this.updateTask(account, rows[index] as unknown as JourneyTask & Row, body);
                }
                if (collection === 'candidates') {
                    return this.updateCandidate(account, rows[index] as unknown as Candidate, body);
                }
                if (collection === 'offers') {
                    return this.updateOffer(account, rows[index] as unknown as Offer, body);
                }
                if (collection === 'jobs') {
                    return this.updateJob(account, rows[index] as unknown as Job, body);
                }
                if (collection === 'documents') {
                    return this.acknowledgeDocument(account, rows[index] as unknown as StoredDocument, body);
                }
                const next = (req.method === 'PATCH'
                    ? { ...rows[index], ...body, id: rows[index].id }
                    : { ...body, id: rows[index].id }) as Row;
                keepStoredFields(collection, next);
                // Approved leave has to fit the balance: check it on approval, and
                // again whenever an approved request changes what it costs.
                const before = rows[index];
                const checkBalance = collection === 'time-off-requests' && next['status'] === 'Approved'
                    && (before['status'] !== 'Approved'
                        || LEAVE_COST_FIELDS.some(field => next[field] !== before[field]));
                if (collection === 'salary-changes') {
                    this.stampDecision(before, next, account);
                }
                if (collection === 'surveys') {
                    const refused = this.surveyChange(before as unknown as StoredSurvey, next as unknown as StoredSurvey);
                    if (refused) return refused;
                }
                if (collection === 'goals') {
                    Object.assign(next, settleGoal(next as unknown as { progress: number; status: 'Done' }), { updatedBy: account.name, updatedAt: daysFromToday(0) });
                }
                // Any change to a request's dates, type, person or status has to make sense,
                // even while it's pending and its balance isn't checked yet.
                const reshaped = collection === 'time-off-requests'
                    && [...LEAVE_COST_FIELDS, 'status' as const, 'comment' as const].some(field => next[field] !== before[field]);
                const refused = (reshaped ? this.timeOffShapeRefusal(next) : null)
                    ?? (checkBalance ? this.leaveRefusal(next as unknown as LeaveBooking, true) : null)
                    ?? this.validateEmployee(collection, next, before)
                    ?? this.validateCatalog(collection, next)
                    ?? this.validateEnrollment(collection, next, before)
                    ?? this.validatePay(collection, next, before)
                    ?? this.validatePerformance(collection, next, before)
                    ?? this.validateJourney(collection, next, before)
                    ?? this.validateBenefits(collection, next, account)
                    ?? (collection === 'surveys' ? this.validateSurvey(next) : null);
                if (refused) {
                    return refused;
                }
                rows[index] = this.normalize(collection, next);
                return ok(this.view(collection, rows[index], account));
            }
            case 'DELETE':
                if (collection === 'surveys' && rows[index]['status'] !== 'Draft') {
                    return fail(409, 'A survey people have seen is kept. Close it instead.');
                }
                if (collection === 'jobs' && this.db.candidates.some(c => c.jobId === id)) {
                    return fail(409, 'People have applied for this job. Close it instead.');
                }
                if (collection === 'candidates' && this.db.offers.some(o => o.candidateId === id)) {
                    return fail(409, 'This candidate has had an offer, which is kept. Reject them instead.');
                }
                this.db['last-ids'] = { ...this.db['last-ids'], [collection]: Math.max(this.db['last-ids']?.[collection] ?? 0, id!) };
                const [removed] = rows.splice(index, 1);
                if (collection === 'employees') {
                    this.handUpReports(removed as unknown as Employee, account);
                    this.removeEmployeeReferences(id!);
                }
                if (collection === 'courses') {
                    this.db.enrollments = this.db.enrollments.filter(e => e.courseId !== id);
                }
                if (collection === 'review-cycles') {
                    this.db.reviews = this.db.reviews.filter(r => r.cycleId !== id);
                }
                if (collection === 'journeys') {
                    this.db['journey-tasks'] = this.db['journey-tasks'].filter(t => t.journeyId !== id);
                }
                return ok({});
            default:
                return fail(405, 'Method not allowed');
        }
    }

    /** Returns a copy of the row as `account` may see it, with derived fields filled in. */
    private view(collection: Collection, row: Row, account: DemoAccount): unknown {
        if (collection === 'surveys') {
            // Who answered stays on the server: only whether you did, and how many did.
            const { respondents, ...survey } = row as unknown as StoredSurvey;
            return {
                ...structuredClone(survey),
                status: effectiveStatus(survey, daysFromToday(0)),
                responded: account.employeeId !== undefined && respondents.includes(account.employeeId),
                responseCount: this.db['survey-responses'].filter(r => r.surveyId === survey.id).length,
                eligible: this.audienceOf(survey),
            };
        }
        if (collection === 'time-off-requests' && !this.decidesLeave(account, row['employeeId'])) {
            // Why someone is away can be about their health or family, whether the
            // type says it or the comment does. It is for them and whoever approves
            // their leave; the rest of the company sees that they are away, and when.
            const { type: _type, comment: _comment, ...request } = row;
            return structuredClone(request);
        }
        if (collection === 'documents') {
            // The file comes only from /documents/:id/content, never in a listing.
            const { content: _, ...record } = row;
            return structuredClone(record);
        }
        const copy = structuredClone(row);
        if (collection === 'reviews') {
            const { managerDrafts, ...stored } = copy as unknown as StoredReview & Row;
            const review = stored as unknown as Review;
            review.stage = reviewStage(review);
            if (review.manager && !review.manager.submittedAt && !this.reviews(account, review)) {
                // Drafts saved before they were kept per author belong to the reviewer.
                delete review.manager;
            }
            const draft = managerDrafts?.[account.email];
            if (draft && !review.manager?.submittedAt) review.manager = draft;
            // The person sees their manager's side once it is shared; everyone
            // else sees their self review once it is submitted. Drafts stay private.
            if (row['employeeId'] === account.employeeId) {
                if (!review.manager?.submittedAt) delete review.manager;
            } else if (!review.self?.submittedAt) {
                delete review.self;
            }
            return review;
        }
        if (collection === 'employees') {
            // Phone and personal email are for HR and the person themselves.
            if (!permissionsFor(account.role).EditEmployeePrivateDetails && row.id !== account.employeeId) {
                for (const field of CONFIDENTIAL_EMPLOYEE_FIELDS) {
                    delete copy[field];
                }
            }
            // Availability follows approved time off, so approving a request
            // that covers today immediately marks the employee as away.
            (copy as unknown as Employee).isAvailable = !this.awayToday().has(row.id);
            // Everyone sees who is contract staff; when it ends is for those involved.
            copy['employmentType'] = this.employmentTypeOf(row.id);
            delete copy['contractEndsAt'];
            const last = latestContract(this.db.contracts, row.id);
            if (last && this.seesContract(account, row.id)) copy['contractEndsAt'] = last.endDate;
        }
        if (collection === 'candidates') return this.candidateView(copy as unknown as Candidate);
        if (collection === 'jobs') {
            const applied = this.db.candidates.filter(c => c.jobId === row.id);
            copy['candidateCount'] = applied.filter(c => c.status !== 'Rejected' && !c.employeeId).length;
            copy['hiredCount'] = applied.filter(c => c.employeeId).length;
        }
        if (collection === 'offers') {
            copy['status'] = offerStatusOn(row as unknown as Offer, daysFromToday(0));
        }
        if (collection === 'contracts' && !this.seesPay(account, row['employeeId'])) {
            for (const field of ['rate', 'rateUnit', 'currency']) delete copy[field];
        }
        if (collection === 'courses') {
            // Totals only: whose training it is stays with them and whoever assigns it.
            const enrolled = this.db.enrollments.filter(e => e.courseId === row.id);
            const total = this.moduleCount(row.id);
            copy['enrolledCount'] = enrolled.length;
            copy['completedCount'] = enrolled.filter(e => e.completedModules > 0 && e.completedModules >= total).length;
        }
        if (collection === 'enrollments') {
            const enrollment = copy as unknown as Enrollment;
            const total = this.moduleCount(enrollment.courseId);
            enrollment.progress = total ? Math.round((enrollment.completedModules / total) * 100) : 0;
            enrollment.status = enrollment.completedModules === 0
                ? 'Not started'
                : enrollment.completedModules >= total ? 'Completed' : 'In progress';
        }
        return copy;
    }

    /** Checks a goal or cycle as it would be saved. */
    private validatePerformance(collection: Collection, row: Row, before?: Row): Result | null {
        if (collection === 'goals') {
            if (!this.db.employees.some(e => e.id === row['employeeId'])) return fail(400, 'Unknown employee');
            const problem = goalProblem(row);
            return problem ? fail(422, problem) : null;
        }
        if (collection === 'review-cycles') {
            const problem = cycleProblem(row);
            if (problem) return fail(422, problem);
            if (!['Open', 'Closed'].includes(row['status'] as string)) return fail(400, 'Unknown status');
            if (before && before['status'] === 'Closed' && row['status'] === 'Open') {
                return fail(409, "A closed cycle can't be reopened.");
            }
            const otherOpen = this.db['review-cycles'].some(c => c.id !== row.id && c.status === 'Open');
            if (row['status'] === 'Open' && otherOpen) return fail(409, 'Close the open cycle before starting another.');
        }
        return null;
    }

    /** Who filed a document, and a name safe to hand back as a download. Whatever the client sent. */
    private documentStamp(account: DemoAccount, body: Record<string, unknown>): Partial<StoredDocument> {
        const requiresAcknowledgement = body['requiresAcknowledgement'] === true;
        return {
            fileName: safeFileName(String(body['fileName'] ?? '')),
            title: String(body['title'] ?? '').trim(),
            uploadedAt: daysFromToday(0),
            uploadedBy: account.name,
            uploadedById: permissionsFor(account.role).ManageDocuments ? undefined : account.employeeId,
            requiresAcknowledgement: requiresAcknowledgement || undefined,
            acknowledgements: requiresAcknowledgement ? [] : undefined,
        };
    }

    private validateDocument(collection: Collection, row: Row): Result | null {
        if (collection !== 'documents') return null;
        if (row['employeeId'] !== undefined && !this.db.employees.some(e => e.id === row['employeeId'])) return fail(400, 'Unknown employee');
        const problem = documentProblem(row);
        if (problem) return fail(422, problem);
        const used = this.db.documents.reduce((sum, d) => sum + d.size, 0);
        if (used + (row['size'] as number) > MAX_TOTAL_DOCUMENT_BYTES) {
            return fail(413, `Document storage is full (${formatBytes(MAX_TOTAL_DOCUMENT_BYTES)} in this demo). Remove a document first.`);
        }
        return null;
    }

    /**
     * Benefits rules, checked on the record as it would be saved. A person's
     * own choice needs an open window (yearly, new joiner or life event) and
     * takes the window's start date, whatever was sent; HR can record one at
     * any time, from a date it picks.
     */
    private validateBenefits(collection: Collection, row: Row, account: DemoAccount): Result | null {
        const today = daysFromToday(0);
        const person = (id: unknown) => this.db.employees.find(e => e.id === id);
        if (collection === 'enrollment-windows') {
            const problem = windowProblem(row);
            if (problem) return fail(422, problem);
            const window = row as unknown as EnrollmentWindow;
            const overlaps = this.db['enrollment-windows'].some(w => w.id !== window.id && w.opensAt <= window.closesAt && window.opensAt <= w.closesAt);
            return overlaps ? fail(409, 'That overlaps another enrollment window.') : null;
        }
        if (collection === 'benefit-plans') {
            const problem = planProblem(row);
            return problem ? fail(422, problem) : null;
        }
        if (collection === 'special-enrollments') {
            const special = row as unknown as SpecialEnrollment;
            if (!person(special.employeeId)) return fail(400, 'Unknown employee');
            if (!LIFE_EVENTS.includes(special.reason)) return fail(422, 'Choose the life event.');
            if (!isIsoDate(special.until) || special.until < today) return fail(422, 'Pick a closing day that is still to come.');
            const limit = new Date(`${today}T00:00:00`);
            limit.setDate(limit.getDate() + 60);
            if (special.until > toIsoDate(limit)) {
                return fail(422, 'A life-event window lasts up to 60 days.');
            }
            return null;
        }
        if (collection !== 'benefit-elections') return null;
        const election = row as unknown as BenefitElection;
        const employee = person(election.employeeId);
        if (!employee) return fail(400, 'Unknown employee');
        const isHR = permissionsFor(account.role).ManageBenefits;
        const window = changeWindow(employee, this.db['enrollment-windows'], this.db['special-enrollments'], today);
        if (!isHR || election.employeeId === account.employeeId) {
            if (!window.open) {
                return fail(409, `Your benefits can't change right now. ${window.nextOpens ? `The next enrollment window opens on ${window.nextOpens}, or ask` : 'Ask'} HR after a life event such as a new baby.`);
            }
            election.effectiveFrom = window.effectiveFrom;
            election.reason = window.reason;
        } else {
            election.effectiveFrom = isIsoDate(election.effectiveFrom) ? election.effectiveFrom : window.open ? window.effectiveFrom : firstOfNextMonth(today);
            election.reason = window.open ? window.reason : `Recorded by ${account.name}`;
        }
        election.submittedAt = today;
        const plan = this.db['benefit-plans'].find(p => p.id === election.planId);
        if (election.planId !== undefined && election.planId !== null && !plan) return fail(422, 'Choose one of the plans on offer.');
        const problem = electionProblem(election, plan, currencyFor(employee.location), today);
        return problem ? fail(422, problem) : null;
    }

    private validateSurvey(row: Row): Result | null {
        if (!('questions' in row) || !('respondents' in row)) return null;
        const problem = surveyProblem(row);
        return problem ? fail(422, problem) : null;
    }

    /**
     * What may change about a survey: anything while it's a draft; once
     * open, only its title, description, closing day and closing it; once
     * closed, nothing. Who has answered never changes this way.
     */
    private surveyChange(before: StoredSurvey, next: StoredSurvey): Result | null {
        const today = daysFromToday(0);
        const was = effectiveStatus(before, today);
        next.respondents = before.respondents;
        next.createdBy = before.createdBy;
        // Counts the API works out are never stored.
        for (const derived of ['responded', 'responseCount', 'eligible']) delete (next as unknown as Record<string, unknown>)[derived];
        if (was === 'Closed') return fail(409, 'A closed survey is kept as it was.');
        if (was === 'Open') {
            const answersWouldShift = JSON.stringify(next.questions) !== JSON.stringify(before.questions) || next.audience !== before.audience;
            if (answersWouldShift) return fail(409, "Questions and audience can't change once a survey is open: answers would stop matching them.");
            if (next.status === 'Draft') return fail(409, "An open survey can't go back to being a draft.");
        }
        if (next.status === 'Open' && was === 'Draft') {
            if (next.closesAt < today) return fail(422, 'Pick a closing day that is still to come.');
            next.openedAt = today;
        }
        if (next.status === 'Closed') {
            if (was === 'Draft') return fail(409, "A draft can't be closed. Open it first, or delete it.");
            next.closedAt = today;
            // Closing early moves the closing day to today.
            if (next.closesAt > today) next.closesAt = today;
        }
        if (!['Draft', 'Open', 'Closed'].includes(next.status)) return fail(400, 'Unknown status');
        return null;
    }

    /** Checks a journey or task as it would be saved. `before` is set for updates. */
    private validateJourney(collection: Collection, row: Row, before?: Row): Result | null {
        if (collection === 'journeys') {
            const journey = row as unknown as Journey;
            if (!this.db.employees.some(e => e.id === journey.employeeId)) return fail(400, 'Unknown employee');
            if (before && (journey.employeeId !== before['employeeId'] || journey.kind !== before['kind'])) {
                return fail(400, "A journey's person and kind can't change. Cancel it and start another.");
            }
            const problem = journeyProblem(journey);
            if (problem) return fail(422, problem);
            if (!['Active', 'Completed', 'Cancelled'].includes(journey.status)) return fail(400, 'Unknown status');
            const clash = journey.status === 'Active' && this.db.journeys.some(j =>
                j.id !== journey.id && j.employeeId === journey.employeeId && j.kind === journey.kind && j.status === 'Active');
            if (clash) return fail(409, `${this.firstName(journey.employeeId)} already has ${journey.kind.toLowerCase()} under way.`);
        }
        if (collection === 'journey-tasks') {
            const journey = this.db.journeys.find(j => j.id === row['journeyId']);
            if (!journey) return fail(400, 'Unknown journey');
            if (journey.status === 'Cancelled') return fail(409, 'This journey was cancelled.');
            const problem = taskProblem(row);
            return problem ? fail(422, problem) : null;
        }
        return null;
    }

    private firstName(employeeId: number): string {
        return this.db.employees.find(e => e.id === employeeId)?.firstName ?? 'They';
    }

    private addTasks(journey: Journey) {
        for (const task of tasksFor(journey, this.employmentTypeOf(journey.employeeId))) {
            this.db['journey-tasks'].push({ id: nextId(this.db['journey-tasks']), ...task });
        }
    }

    /** Someone added to People with a start date gets onboarding, unless they started over a month ago. */
    private startOnboarding(person: Employee, account: DemoAccount) {
        if (!person.startDate || person.startDate < offsetDate(daysFromToday(0), -30)) return;
        const journey: Journey = {
            id: nextId(this.db.journeys), employeeId: person.id, kind: 'Onboarding', date: person.startDate,
            status: 'Active', startedBy: account.name, startedAt: daysFromToday(0),
        };
        this.db.journeys.push(journey);
        this.addTasks(journey);
    }

    /**
     * Ticks or unticks a task, which falls to its owner: HR's to whoever runs
     * journeys, a manager's to anyone above the person, the person's to them.
     * Changing anything else about a task is for whoever runs journeys.
     */
    private updateTask(account: DemoAccount, task: JourneyTask & Row, body: Record<string, unknown>): Result {
        const journey = this.db.journeys.find(j => j.id === task.journeyId);
        if (!journey || journey.status === 'Cancelled') return fail(409, 'This journey was cancelled.');
        const runsJourneys = permissionsFor(account.role).ManageJourneys;
        const keys = Object.keys(body);
        if (keys.length === 1 && keys[0] === 'done' && typeof body['done'] === 'boolean') {
            const first = this.firstName(task.employeeId);
            const mayDo = runsJourneys
                || (task.owner === 'Employee' && account.employeeId === task.employeeId)
                || (task.owner === 'Manager' && this.manages(account, task.employeeId));
            if (!mayDo) {
                return fail(403, task.owner === 'HR' ? 'This task is for HR.'
                    : task.owner === 'Manager' ? `This task is for ${first}'s manager.` : `This task is for ${first}.`);
            }
            if (body['done']) {
                task.doneAt = daysFromToday(0);
                task.doneBy = account.name;
            } else {
                delete task.doneAt;
                delete task.doneBy;
            }
            // The journey finishes with its last task, and reopens if one is unticked.
            const all = this.db['journey-tasks'].filter(t => t.journeyId === journey.id);
            journey.status = all.every(t => t.doneAt) ? 'Completed' : 'Active';
            return ok(structuredClone(task));
        }
        if (!runsJourneys) return forbidden('ManageJourneys');
        // Only what the task is. Who did it and when is recorded by ticking it, above.
        const changes = Object.fromEntries(Object.entries(body).filter(([key]) => ['title', 'owner', 'dueDate'].includes(key)));
        const problem = taskProblem({ ...task, ...changes });
        if (problem) return fail(422, problem);
        Object.assign(task, changes);
        return ok(structuredClone(task));
    }

    /** A new cycle gives everyone who had started by its end a review, with their manager as reviewer. */
    private startCycle(cycle: ReviewCycle) {
        for (const person of this.db.employees) {
            if (person.startDate && person.startDate > cycle.periodEnd) continue;
            // Contract staff are judged on what they deliver, not reviewed.
            if (this.employmentTypeOf(person.id) === 'Contract') continue;
            this.db.reviews.push({
                id: nextId(this.db.reviews),
                cycleId: cycle.id,
                employeeId: person.id,
                ...(person.managerId ? { reviewerId: person.managerId } : {}),
            });
        }
    }

    /**
     * One step of a review: the person writes or submits their side, a
     * reviewer writes or submits theirs (which shares it), or the person
     * acknowledges what was shared. Each step checks who is asking.
     */
    private updateReview(account: DemoAccount, review: StoredReview & Row, body: Record<string, unknown>): Result {
        const cycle = this.db['review-cycles'].find(c => c.id === review.cycleId);
        if (!cycle || cycle.status !== 'Open') {
            return fail(409, 'This review cycle is closed, so its reviews can no longer change.');
        }
        const today = daysFromToday(0);
        const isSelf = account.employeeId === review.employeeId;
        const submit = body['submit'] === true;
        const part = (input: Partial<ReviewPart>): ReviewPart => ({
            ...(input.rating ? { rating: input.rating } : {}),
            highlights: input.highlights ?? '',
            growth: input.growth ?? '',
            ...(submit ? { submittedAt: today, author: account.name } : {}),
        });

        if ('self' in body) {
            if (!isSelf) return fail(403, 'Only the person being reviewed writes their self review.');
            if (review.self?.submittedAt) return fail(409, 'The self review has already been submitted.');
            const problem = reviewPartProblem(body['self'] as Partial<ReviewPart>, submit);
            if (problem) return fail(422, problem);
            review.self = part(body['self'] as Partial<ReviewPart>);
        } else if ('manager' in body) {
            if (isSelf) return fail(403, "You can't write the manager's side of your own review.");
            const permissions = permissionsFor(account.role);
            if (!permissions.ReviewPerformance && !permissions.ManagePerformance) return forbidden('ReviewPerformance');
            if (!inScope(this.scope(account), review.employeeId)) return outsideTeam();
            if (!managerCanWrite(review, cycle, today)) {
                return fail(409, review.manager?.submittedAt
                    ? 'This review has already been shared.'
                    : "The manager's review opens once the self review is in, or once it is due.");
            }
            const problem = reviewPartProblem(body['manager'] as Partial<ReviewPart>, submit);
            if (problem) return fail(422, problem);
            const side = part(body['manager'] as Partial<ReviewPart>);
            if (submit) {
                review.manager = side;
                delete review.managerDrafts;
            } else {
                // One draft per author: HR and a lead can both have one, and neither sees or overwrites the other's.
                review.managerDrafts = { ...review.managerDrafts, [account.email]: side };
            }
        } else if (body['acknowledge'] === true) {
            if (!isSelf) return fail(403, 'Only the person being reviewed acknowledges it.');
            if (!review.manager?.submittedAt) return fail(409, 'There is nothing to acknowledge until the review is shared.');
            if (review.acknowledgedAt) return fail(409, 'This review is already acknowledged.');
            review.acknowledgedAt = today;
        } else {
            return fail(400, 'Send one step: self, manager or acknowledge.');
        }
        return ok(this.view('reviews', review, account));
    }

    /** Whether `account` is the reviewer named on a review, or HR where there is none. */
    private reviews(account: DemoAccount, review: Pick<Review, 'reviewerId'>): boolean {
        return review.reviewerId === undefined
            ? permissionsFor(account.role).ManagePerformance
            : review.reviewerId === account.employeeId;
    }

    /** Who asked for a salary change: HR's are recorded as decided, a lead's wait for HR. */
    private newSalaryChangeStamp(account: DemoAccount): Partial<SalaryChange> {
        const today = daysFromToday(0);
        const decided = permissionsFor(account.role).ManageCompensation;
        // Whatever the client sent, the API says who asked and who decided.
        return {
            status: decided ? 'Approved' : 'Pending',
            proposedBy: account.name,
            proposedAt: today,
            decidedBy: decided ? account.name : undefined,
            decidedAt: decided ? today : undefined,
        };
    }

    /** Keeps who proposed a change, and records who decided it when its status moves. */
    private stampDecision(before: Row, next: Row, account: DemoAccount) {
        next['proposedBy'] = before['proposedBy'];
        next['proposedAt'] = before['proposedAt'];
        if (next['status'] !== before['status']) {
            next['decidedBy'] = account.name;
            next['decidedAt'] = daysFromToday(0);
        } else {
            next['decidedBy'] = before['decidedBy'];
            next['decidedAt'] = before['decidedAt'];
        }
        for (const key of ['decidedBy', 'decidedAt', 'proposedBy', 'proposedAt']) {
            if (next[key] === undefined) delete next[key];
        }
    }

    /** Checks a pay record as it would be saved. `before` is set for updates. */
    private validatePay(collection: Collection, row: Row, before?: Row): Result | null {
        const person = (id: unknown) => this.db.employees.some(e => e.id === id);
        switch (collection) {
            case 'salary-changes': {
                if (!person(row['employeeId'])) return fail(400, 'Unknown employee');
                if (!PAY_CHANGE_STATUSES.includes(row['status'] as SalaryChange['status'])) return fail(400, 'Unknown status');
                const problem = salaryChangeProblem(row);
                return problem ? fail(422, problem) : null;
            }
            case 'stock-grants': {
                if (!person(row['employeeId'])) return fail(400, 'Unknown employee');
                const problem = grantProblem(row, daysFromToday(0));
                return problem ? fail(422, problem) : null;
            }
            case 'share-prices': {
                const problem = sharePriceProblem(row);
                return problem ? fail(422, problem) : null;
            }
            case 'pay-bands': {
                const band = row as unknown as PayBand;
                const known = ['Developer', 'Designer', 'QA', 'Manager'].includes(band.position)
                    && ['Junior', 'Middle', 'Senior', 'Lead'].includes(band.level)
                    && PAY_CURRENCIES.includes(band.currency);
                if (!known) return fail(400, 'A band needs a known role, level and currency.');
                const clash = this.db['pay-bands'].some(b => b.id !== band.id
                    && b.position === band.position && b.level === band.level && b.currency === band.currency);
                if (clash) return fail(409, `There is already a ${band.currency} band for ${band.level} ${band.position}.`);
                const problem = bandProblem(band);
                return problem ? fail(422, problem) : null;
            }
            default:
                return null;
        }
    }

    /** Never one that a removed record had. */
    private newId(collection: Collection): number {
        return Math.max(nextId(this.db[collection] as { id: number }[]), (this.db['last-ids']?.[collection] ?? 0) + 1);
    }

    // ---------- Hiring ----------

    /** Anyone with a contract is contract staff. Worked out, so it can't disagree with their contracts. */
    private employmentTypeOf(employeeId: number): EmploymentType {
        const contractors = this.memoized('contractors', () => new Set(this.db.contracts.map(c => c.employeeId)));
        return contractors.has(employeeId) ? 'Contract' : 'Permanent';
    }

    /** The person, whoever may see their pay, and whoever runs onboarding (without the rate, see view). */
    private seesContract(account: DemoAccount, employeeId: unknown): boolean {
        return this.seesPay(account, employeeId) || permissionsFor(account.role).ManageJourneys;
    }

    /** Salaries, equity and benefits are for permanent staff. */
    private validateEmployment(collection: Collection, row: Row): Result | null {
        const refused = { 'salary-changes': "Contract staff are paid the rate in their contract, not a salary.", 'stock-grants': "Contract staff can't be granted equity.", 'benefit-elections': "Contract staff aren't covered by company benefits.", 'special-enrollments': "Contract staff aren't covered by company benefits." } as Partial<Record<Collection, string>>;
        const reason = refused[collection];
        return reason && this.employmentTypeOf(row['employeeId'] as number) === 'Contract' ? fail(422, reason) : null;
    }

    /** A candidate with what the board needs: their job, and where their latest offer stands. */
    private candidateView(candidate: Candidate): Candidate {
        const job = this.db.jobs.find(j => j.id === candidate.jobId);
        const offer = this.db.offers.filter(o => o.candidateId === candidate.id).at(-1);
        return {
            ...candidate,
            employmentType: offer?.employmentType ?? job?.employmentType ?? 'Permanent',
            ...(job ? { jobTitle: job.title } : {}),
            ...(offer ? { offerStatus: offerStatusOn(offer, daysFromToday(0)), offerExpiresAt: offer.expiresAt } : {}),
        };
    }

    private addCandidate(body: Record<string, unknown>, account: DemoAccount): Result {
        const job = this.db.jobs.find(j => j.id === body['jobId']);
        if (!job) return fail(422, 'Choose the job they are applying for.');
        if (job.status !== 'Open') return fail(409, `“${job.title}” isn't open for applications.`);
        const candidate = {
            // They apply at the job's role and level unless told otherwise.
            position: job.position, level: job.level,
            ...pick(body, ['firstName', 'lastName', 'email', 'phone', 'position', 'level', 'source']),
            id: this.newId('candidates'), jobId: job.id, status: 'CV evaluation', offerAccepted: false, appliedAt: daysFromToday(0),
        } as Candidate;
        const problem = candidateProblem(candidate, this.db.employees);
        if (problem) return fail(422, problem);
        const email = candidate.email.toLowerCase();
        if (this.db.candidates.some(c => c.jobId === job.id && c.email.toLowerCase() === email)) {
            return fail(409, `${candidate.email} has already applied for this job.`);
        }
        this.db.candidates.push(candidate);
        return ok(this.view('candidates', candidate as unknown as Row, account), 201);
    }

    /** Moves someone through the pipeline, or ticks their checks. Offers and hiring have steps of their own. */
    private updateCandidate(account: DemoAccount, candidate: Candidate, body: Record<string, unknown>): Result {
        if (candidate.employeeId) return fail(409, `${candidate.firstName} has already joined. Change their record in People.`);
        if (body['offerAccepted'] === true) return fail(409, 'Record the answer on their offer.');
        if ('employeeId' in body) return fail(409, 'Add them to People from their offer.');
        const next = { ...candidate, ...pick(body, CANDIDATE_FIELDS) } as Candidate;
        if (next.jobId !== candidate.jobId && !this.db.jobs.some(j => j.id === next.jobId)) return fail(422, 'Choose one of the jobs.');
        const problem = candidateProblem(next, this.db.employees);
        if (problem) return fail(422, problem);
        if (body['checks'] !== undefined) {
            const wanted = body['checks'] as Record<string, unknown> | null;
            const known = preStartChecks(this.candidateView(candidate).employmentType);
            if (!candidate.offerAccepted) return fail(409, 'Checks start once they accept the offer.');
            if (!wanted || typeof wanted !== 'object' || !Object.keys(wanted).every(name => known.includes(name))) return fail(422, 'Unknown check.');
            next.checks = { ...candidate.checks };
            for (const [name, done] of Object.entries(wanted)) {
                if (done !== true) delete next.checks[name];
                else next.checks[name] ??= { doneAt: daysFromToday(0), doneBy: account.name };
            }
        }
        if (next.status !== 'Approved') {
            // Leaving the offer stage closes whatever was on the table.
            next.offerAccepted = false;
            delete next.checks;
            for (const offer of this.db.offers) {
                if (offer.candidateId !== candidate.id || !isLiveOffer(offer.status)) continue;
                const before = structuredClone(offer) as unknown as Row;
                offer.status = 'Withdrawn';
                const entry = describeChange('offers', 'PATCH', before, offer as unknown as Row, this.db.employees);
                if (entry) this.audit(account, entry);
            }
        }
        this.db.candidates[this.db.candidates.indexOf(candidate)] = next;
        return ok(this.view('candidates', next as unknown as Row, account));
    }

    private addJob(body: Record<string, unknown>, account: DemoAccount): Result {
        const job = {
            ...defaultsFor('jobs'), ...jobFields(body), id: this.newId('jobs'), createdBy: account.name, createdAt: daysFromToday(0),
        } as Job;
        const problem = jobProblem(job, this.db.employees);
        if (problem) return fail(422, problem);
        if (job.status !== 'Draft' && job.status !== 'Open') return fail(422, 'A new job is a draft or open.');
        this.db.jobs.push(job);
        return ok(this.view('jobs', job as unknown as Row, account), 201);
    }

    private updateJob(account: DemoAccount, job: Job, body: Record<string, unknown>): Result {
        const next = { ...job, ...jobFields(body) } as Job;
        const problem = jobProblem(next, this.db.employees);
        if (problem) return fail(422, problem);
        const hired = this.db.candidates.filter(c => c.jobId === job.id && c.employeeId).length;
        if (next.openings < hired) return fail(422, `${hired} already hired for this job, so it needs at least that many openings.`);
        if (next.employmentType !== job.employmentType && this.db.offers.some(o => this.db.candidates.some(c => c.id === o.candidateId && c.jobId === job.id))) {
            return fail(409, "Offers have gone out for this job, so it can't change between permanent and contract.");
        }
        Object.assign(job, next);
        return ok(this.view('jobs', job as unknown as Row, account));
    }

    private writeOffer(body: Record<string, unknown>, account: DemoAccount): Result {
        const candidate = this.db.candidates.find(c => c.id === body['candidateId']);
        if (!candidate) return fail(422, 'Unknown candidate');
        if (candidate.employeeId) return fail(409, `${candidate.firstName} has already joined.`);
        if (candidate.status !== 'Approved') return fail(409, 'Finish the interview before making an offer.');
        if (this.db.offers.some(o => o.candidateId === candidate.id && isLiveOffer(o.status))) {
            return fail(409, `${candidate.firstName} already has an offer. Withdraw it to write another.`);
        }
        const terms = termsOf(body);
        const problem = offerProblem(terms, this.db.employees, daysFromToday(0));
        if (problem) return fail(422, problem);
        const offer = {
            ...terms, id: this.newId('offers'), candidateId: candidate.id, candidateName: `${candidate.firstName} ${candidate.lastName}`,
            status: 'Draft', createdBy: account.name, createdAt: daysFromToday(0),
        } as Offer;
        this.db.offers.push(offer);
        return ok(this.view('offers', offer as unknown as Row, account), 201);
    }

    /**
     * PATCH /offers/:id with { action, reason? } moves an offer on; with terms
     * it edits a draft. HR approves what others submit, and HR's own offers
     * need no second step. Approved terms can't be edited, so what is sent is
     * always what was approved.
     */
    private updateOffer(account: DemoAccount, offer: Offer, body: Record<string, unknown>): Result {
        const today = daysFromToday(0);
        const candidate = this.db.candidates.find(c => c.id === offer.candidateId);
        if (!candidate) return fail(404, 'That candidate was removed.');
        if (offer.employeeId) return fail(409, `${candidate.firstName} has already joined.`);
        const status = offerStatusOn(offer, today);
        const action = body['action'];

        if (action === undefined) {
            if (status !== 'Draft') return fail(409, 'Only a draft can be edited. Withdraw this offer to write another.');
            const terms = termsOf({ ...offer, ...body });
            const problem = offerProblem(terms, this.db.employees, today);
            if (problem) return fail(422, problem);
            const { id, candidateId, candidateName, createdBy, createdAt, reason } = offer;
            this.db.offers[this.db.offers.indexOf(offer)] = {
                ...terms, id, candidateId, candidateName, status: 'Draft', createdBy, createdAt, ...(reason ? { reason } : {}),
            } as Offer;
            return ok(this.view('offers', this.db.offers.find(o => o.id === id) as unknown as Row, account));
        }

        const decides = permissionsFor(account.role).ManageCompensation;
        if ((action === 'approve' || action === 'return') && !decides) return fail(403, 'Only HR approves offers.');
        const next = nextOfferStatus(status, action);
        if (!next) {
            return fail(409, status === 'Expired' ? 'This offer has expired. Withdraw it and write another.' : `That can't be done while the offer is ${status.toLowerCase()}.`);
        }
        const reason = body['reason'];
        if (reason !== undefined && (typeof reason !== 'string' || reason.length > 500)) return fail(422, 'Keep the reason under 500 characters.');
        if (action === 'return' && !(reason as string | undefined)?.trim()) return fail(422, 'Say what needs to change.');
        if (action === 'submit' || action === 'approve' || action === 'send') {
            // Dates move on while an offer waits, and people leave.
            const problem = offerProblem(offer, this.db.employees, today);
            if (problem) return fail(422, problem);
        }

        offer.status = next;
        delete offer.reason;
        if (typeof reason === 'string' && reason.trim()) offer.reason = reason.trim();
        if (action === 'approve' || (action === 'submit' && decides)) {
            Object.assign(offer, { status: 'Approved', approvedBy: account.name, approvedAt: today });
        }
        if (action === 'send') offer.sentAt = today;
        if (action === 'accept' || action === 'decline') offer.answeredAt = today;
        candidate.offerAccepted = offer.status === 'Accepted';
        if (!candidate.offerAccepted) delete candidate.checks;
        return ok(this.view('offers', offer as unknown as Row, account));
    }

    /**
     * POST /candidates/:id/hire. Adds someone to People on the terms they
     * accepted, in one step: their record, mandatory training and onboarding,
     * then a first salary or a contract. Fills the job when it was the last opening.
     */
    private hire(req: HttpRequest<unknown>, id: number): Result {
        const account = this.signedIn(req);
        if (!account) return fail(401, 'Your session has ended. Sign in again.');
        if (req.method !== 'POST') return fail(405, 'Method not allowed');
        const missing = (['ManageHiring', 'CreateEmployee'] as const).find(p => !permissionsFor(account.role)[p]);
        if (missing) {
            const refusal = forbidden(missing);
            this.audit(account, { action: 'Refused', entity: 'candidates', entityId: id, summary: `Refused: ${(refusal.body as { message: string }).message}` });
            return refusal;
        }
        const candidate = this.db.candidates.find(c => c.id === id);
        if (!candidate) return fail(404, `No candidates record with id ${id}`);
        if (candidate.employeeId) return fail(409, `${candidate.firstName} has already joined.`);
        const offer = this.db.offers.find(o => o.candidateId === id && o.status === 'Accepted');
        if (!offer || !candidate.offerAccepted) return fail(409, `${candidate.firstName} hasn't accepted an offer yet.`);
        if (!checksDone(candidate, offer.employmentType)) return fail(409, 'Finish the pre-start checks first.');

        const body = {
            firstName: candidate.firstName, lastName: candidate.lastName, email: this.freeWorkEmail(candidate),
            position: candidate.position, level: candidate.level, jobTitle: offer.title, department: offer.department,
            // If the top of the line has left, they report to nobody, like that person's other reports.
            location: offer.location, managerId: this.db.employees.some(e => e.id === offer.managerId) ? offer.managerId : null, startDate: offer.startDate, personalEmail: candidate.email,
            ...(candidate.phone ? { phone: candidate.phone } : {}),
        };
        const created = this.rest('employees', undefined, req.clone({ method: 'POST', body }), new URLSearchParams());
        if (created.status >= 400) return created;
        const employeeId = (created.body as Employee).id;
        const log = (collection: Collection, row: unknown) => {
            const entry = describeChange(collection, 'POST', undefined, row as Row, this.db.employees);
            if (entry) this.audit(account, entry);
        };
        log('employees', this.db.employees.find(e => e.id === employeeId));

        const today = daysFromToday(0);
        if (offer.employmentType === 'Contract') {
            const contract = {
                id: this.newId('contracts'), employeeId, startDate: offer.startDate, endDate: offer.endDate, rate: offer.rate, rateUnit: offer.rateUnit,
                currency: offer.currency, engagement: offer.engagement, ...(offer.company ? { company: offer.company } : {}),
                noticeWeeks: offer.noticeWeeks, createdBy: account.name, createdAt: today,
            } as Contract;
            this.db.contracts.push(contract);
            this.memo.clear();
            log('contracts', contract);
            // Now they count as contract staff, swap the checklist they were given for theirs.
            const journey = this.db.journeys.find(j => j.employeeId === employeeId);
            if (journey) {
                this.db['journey-tasks'] = this.db['journey-tasks'].filter(t => t.journeyId !== journey.id);
                this.addTasks(journey);
            }
        } else {
            const salary = {
                id: nextId(this.db['salary-changes']), employeeId, effectiveDate: offer.startDate, baseSalary: offer.baseSalary, currency: offer.currency,
                reason: 'New hire', status: 'Approved', proposedBy: offer.createdBy, proposedAt: offer.createdAt, decidedBy: offer.approvedBy, decidedAt: offer.approvedAt,
            } as SalaryChange;
            this.db['salary-changes'].push(salary);
            log('salary-changes', salary);
        }
        offer.employeeId = employeeId;
        candidate.employeeId = employeeId;
        const job = this.db.jobs.find(j => j.id === candidate.jobId);
        if (job && job.status !== 'Closed' && this.db.candidates.filter(c => c.jobId === job.id && c.employeeId).length >= job.openings) {
            job.status = 'Filled';
        }
        return ok(this.view('candidates', candidate as unknown as Row, account), 201);
    }

    /** first.last@, or first.last2@ when somebody already has it. */
    private freeWorkEmail(person: Pick<Candidate, 'firstName' | 'lastName'>): string {
        const wanted = workEmail(person.firstName, person.lastName);
        const taken = new Set(this.db.employees.map(e => e.email.toLowerCase()));
        let email = wanted;
        for (let n = 2; taken.has(email.toLowerCase()); n++) email = wanted.replace('@', `${n}@`);
        return email;
    }

    /** POST /contracts with { employeeId, endDate, rate, rateUnit }: a new term that follows on from the last. */
    private extendContract(body: Record<string, unknown>, account: DemoAccount): Result {
        const employeeId = body['employeeId'] as number;
        const last = latestContract(this.db.contracts, employeeId);
        if (!last) return fail(422, 'Only contract staff have contracts to extend. New ones join through Hiring.');
        if (this.db.journeys.some(j => j.employeeId === employeeId && j.kind === 'Offboarding' && j.status === 'Active')) {
            return fail(409, `${this.firstName(employeeId)} is being offboarded. Cancel that before extending.`);
        }
        const today = daysFromToday(0);
        const terms = { rate: last.rate, rateUnit: last.rateUnit, ...pick(body, ['rate', 'rateUnit', 'endDate']) };
        const problem = extensionProblem(terms, last, today);
        if (problem) return fail(422, problem);
        const contract = {
            ...last, ...terms, id: this.newId('contracts'), startDate: extensionStart(last, today), createdBy: account.name, createdAt: today,
        } as Contract;
        this.db.contracts.push(contract);
        return ok(this.view('contracts', contract as unknown as Row, account), 201);
    }

    private validateEmployee(collection: Collection, row: Row, before?: Row): Result | null {
        if (collection !== 'employees') return null;
        const problem = employeeProblem(row, this.db.employees, before);
        return problem ? fail(422, problem) : null;
    }

    /** When a manager leaves, their reports, and the people being hired for them, go to whoever they reported to, and the log says so. */
    private handUpReports(leaver: Employee, account: DemoAccount) {
        const above = this.db.employees.some(e => e.id === leaver.managerId) ? leaver.managerId : null;
        if (above != null) {
            for (const job of this.db.jobs) if (job.hiringManagerId === leaver.id) job.hiringManagerId = above;
            for (const offer of this.db.offers) if (offer.managerId === leaver.id) offer.managerId = above;
        }
        for (const report of this.db.employees.filter(e => e.managerId === leaver.id)) {
            const before = { ...report } as unknown as Row;
            report.managerId = above;
            const entry = describeChange('employees', 'PATCH', before, report as unknown as Row, this.db.employees);
            if (entry) this.audit(account, entry);
        }
    }

    private validateCreate(collection: Collection, body: Record<string, unknown>): Result | null {
        if (collection === 'time-off-requests') {
            return this.leaveRefusal(body as unknown as LeaveBooking);
        }
        return this.validateEnrollment(collection, body);
    }

    /** A real course, a real person, and one enrollment for the two of them. `before` is set for updates. */
    private validateEnrollment(collection: Collection, row: Record<string, unknown>, before?: Row): Result | null {
        if (collection !== 'enrollments') return null;
        if (!this.db.courses.some(c => c.id === row['courseId'])) {
            return fail(400, 'Unknown course');
        }
        if (!this.db.employees.some(e => e.id === row['employeeId'])) {
            return fail(400, 'Unknown employee');
        }
        if (row['dueDate'] !== undefined && row['dueDate'] !== null && !isIsoDate(row['dueDate'])) {
            return fail(422, 'Pick a real due date.');
        }
        if (this.db.enrollments.some(e => e.id !== before?.id && e.courseId === row['courseId'] && e.employeeId === row['employeeId'])) {
            return fail(409, 'This employee is already enrolled in the course');
        }
        return null;
    }

    /** Courses and projects, as they would be saved. Other people's pages are worked out from their lists, so a bad one would break those too. */
    private validateCatalog(collection: Collection, row: Row): Result | null {
        const problem = collection === 'courses' ? courseProblem(row)
            : collection === 'projects' ? projectProblem(row, this.db.employees, this.db.projects) : null;
        return problem ? fail(422, problem) : null;
    }

    /** Keeps stored rows consistent: enrollment progress stays in range and completion is dated. */
    private normalize(collection: Collection, row: Row): Row {
        if (collection !== 'enrollments') return row;
        const enrollment = row as unknown as StoredEnrollment & Row;
        const total = this.moduleCount(enrollment.courseId);
        enrollment.completedModules = Math.min(Math.max(Math.round(Number(enrollment.completedModules) || 0), 0), total);
        if (enrollment.completedModules >= total) {
            enrollment.completedAt ??= daysFromToday(0);
        } else {
            delete enrollment.completedAt;
        }
        return enrollment;
    }

    private moduleCount(courseId: number): number {
        return this.db.courses.find(c => c.id === courseId)?.modules.length ?? 0;
    }

    private enrollInMandatoryCourses(employeeId: number) {
        for (const course of this.db.courses.filter(c => c.mandatory)) {
            this.db.enrollments.push({
                id: nextId(this.db.enrollments),
                courseId: course.id,
                employeeId,
                assignedAt: daysFromToday(0),
                dueDate: daysFromToday(MANDATORY_COURSE_DUE_DAYS),
                completedModules: 0,
            });
        }
    }

    private removeEmployeeReferences(employeeId: number) {
        this.db.enrollments = this.db.enrollments.filter(e => e.employeeId !== employeeId);
        this.db['time-off-requests'] = this.db['time-off-requests'].filter(r => r.employeeId !== employeeId);
        this.db['salary-changes'] = this.db['salary-changes'].filter(c => c.employeeId !== employeeId);
        this.db['stock-grants'] = this.db['stock-grants'].filter(g => g.employeeId !== employeeId);
        this.db.goals = this.db.goals.filter(g => g.employeeId !== employeeId);
        this.db.reviews = this.db.reviews.filter(r => r.employeeId !== employeeId);
        this.db.journeys = this.db.journeys.filter(j => j.employeeId !== employeeId);
        this.db['journey-tasks'] = this.db['journey-tasks'].filter(t => t.employeeId !== employeeId);
        this.db['benefit-elections'] = this.db['benefit-elections'].filter(e => e.employeeId !== employeeId);
        this.db['special-enrollments'] = this.db['special-enrollments'].filter(s => s.employeeId !== employeeId);
        this.db.documents = this.db.documents.filter(d => d.employeeId !== employeeId);
        this.db.contracts = this.db.contracts.filter(c => c.employeeId !== employeeId);
        // Their offer held their pay: it goes with them.
        this.db.offers = this.db.offers.filter(o => o.employeeId !== employeeId);
        for (const project of this.db.projects) {
            project.employees = project.employees.filter(id => id !== employeeId);
        }
    }

    private load(): DemoDatabase {
        try {
            const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<DemoDatabase> | null;
            if (stored && ['employees', 'projects', 'candidates', 'time-off-requests', 'users'].every(key => Array.isArray(stored[key as keyof DemoDatabase]))) {
                return migrate(stored);
            }
        } catch {
            // Unreadable or blocked storage: fall back to fresh seed data.
        }
        return createDemoDatabase();
    }

    /**
     * Picks up what another tab has saved since this one last read or wrote.
     * Each tab holds its own copy and saves all of it, so working from an old
     * one would undo the other tab's changes, audit entries included.
     */
    private catchUp() {
        const latest = readRevision();
        // No revision means the data was cleared, or never saved: keep what's here.
        if (latest === null || latest === this.revision) return;
        this.revision = latest;
        this.db = this.load();
    }

    private save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db));
            this.revision = toHex(crypto.getRandomValues(new Uint8Array(8)));
            localStorage.setItem(REVISION_KEY, this.revision);
        } catch {
            // Storage may be full or blocked; the demo keeps working in memory.
        }
    }
}

function readRevision(): string | null {
    try {
        return localStorage.getItem(REVISION_KEY);
    } catch {
        return null;
    }
}

/** json-server style filtering: `field=value` matches exactly, `field_like=value` matches a substring or array member. */
function matches(row: Row, query: URLSearchParams): boolean {
    for (const [key, value] of query) {
        const isLike = key.endsWith('_like');
        const field = row[isLike ? key.slice(0, -'_like'.length) : key];
        if (Array.isArray(field)) {
            if (!field.map(String).includes(value)) {
                return false;
            }
        } else if (isLike) {
            if (!String(field ?? '').toLowerCase().includes(value.toLowerCase())) {
                return false;
            }
        } else if (String(field) !== value) {
            return false;
        }
    }
    return true;
}

/** Brings data saved by an older version up to date, keeping the visitor's changes. */
function migrate(stored: Partial<DemoDatabase>): DemoDatabase {
    const seed = createDemoDatabase();
    const db = { ...seed, ...stored } as DemoDatabase;
    // Pay arrived later: seed it for the people who are still there.
    if (!Array.isArray(stored['salary-changes']) || !Array.isArray(stored['stock-grants'])
        || !Array.isArray(stored['pay-bands']) || !Array.isArray(stored['share-prices'])) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db['pay-bands'] = seed['pay-bands'];
        db['share-prices'] = seed['share-prices'];
        db['salary-changes'] = seed['salary-changes'].filter(c => employeeIds.has(c.employeeId));
        db['stock-grants'] = seed['stock-grants'].filter(g => employeeIds.has(g.employeeId));
    }
    // Benefits arrived after surveys.
    if (!Array.isArray(stored['benefit-plans']) || !Array.isArray(stored['benefit-elections'])
        || !Array.isArray(stored['enrollment-windows']) || !Array.isArray(stored['special-enrollments'])) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db['benefit-plans'] = seed['benefit-plans'];
        db['enrollment-windows'] = seed['enrollment-windows'];
        db['benefit-elections'] = seed['benefit-elections'].filter(e => employeeIds.has(e.employeeId));
        db['special-enrollments'] = [];
    }
    // Surveys arrived after documents.
    if (!Array.isArray(stored.surveys) || !Array.isArray(stored['survey-responses'])) {
        db.surveys = seed.surveys;
        db['survey-responses'] = seed['survey-responses'];
    }
    // Documents arrived with the audit log.
    if (!Array.isArray(stored.documents)) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db.documents = seed.documents.filter(d => d.employeeId === undefined || employeeIds.has(d.employeeId));
    }
    // The audit log starts from the seed entries for data saved before it existed.
    if (!Array.isArray(stored['audit-log'])) {
        db['audit-log'] = seed['audit-log'];
    }
    // Onboarding and offboarding arrived after that.
    if (!Array.isArray(stored.journeys) || !Array.isArray(stored['journey-tasks'])) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db.journeys = seed.journeys.filter(j => employeeIds.has(j.employeeId));
        db['journey-tasks'] = seed['journey-tasks'].filter(t => employeeIds.has(t.employeeId));
    }
    // Jobs, offers and contract staff arrived last. Seeded offers only fit seeded
    // candidates who are still where they were; nobody already in People changes type.
    if (!Array.isArray(stored.jobs) || !Array.isArray(stored.offers) || !Array.isArray(stored.contracts)) {
        const seededCandidates = new Map(seed.candidates.map(c => [c.id, c]));
        const unchanged = (c: Candidate) => {
            const fresh = seededCandidates.get(c.id);
            return !!fresh && fresh.email === c.email && fresh.status === c.status && fresh.offerAccepted === c.offerAccepted && !c.employeeId;
        };
        const keep = new Set(db.candidates.filter(unchanged).map(c => c.id));
        const managers = new Set(db.employees.map(e => e.id));
        db.jobs = seed.jobs.filter(j => managers.has(j.hiringManagerId));
        const jobIds = new Set(db.jobs.map(j => j.id));
        db.offers = seed.offers.filter(o => keep.has(o.candidateId) && managers.has(o.managerId));
        db.contracts = [];
        const accepted = new Set(db.offers.filter(o => o.status === 'Accepted').map(o => o.candidateId));
        db.candidates = db.candidates.map(c => {
            const fresh = seededCandidates.get(c.id);
            const known = fresh?.email === c.email && fresh.jobId !== undefined && jobIds.has(fresh.jobId);
            return {
                ...c,
                ...(known ? { jobId: fresh.jobId, source: fresh.source } : {}),
                // Accepted before offers had terms: the terms still have to be written down.
                offerAccepted: c.employeeId ? c.offerAccepted : c.offerAccepted && accepted.has(c.id),
            };
        });
    }
    // Performance arrived later still.
    if (!Array.isArray(stored.goals) || !Array.isArray(stored['review-cycles']) || !Array.isArray(stored.reviews)) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db['review-cycles'] = seed['review-cycles'];
        db.goals = seed.goals.filter(g => employeeIds.has(g.employeeId));
        db.reviews = seed.reviews.filter(r => employeeIds.has(r.employeeId));
    }
    if (!Array.isArray(stored.courses) || !Array.isArray(stored.enrollments)) {
        const employeeIds = new Set(db.employees.map(e => e.id));
        db.courses = seed.courses;
        db.enrollments = seed.enrollments.filter(e => employeeIds.has(e.employeeId));
    }
    // Built-in accounts now live in code, so stale saved copies (with old
    // emails or permissions) can no longer shadow them.
    const builtIn = new Set(DEMO_ACCOUNTS.map(a => a.email));
    db.users = db.users
        .filter(u => !builtIn.has(u.email.toLowerCase()) && !u.email.toLowerCase().endsWith(`@${LEGACY_DEMO_DOMAIN}`))
        // Older versions kept registered passwords as typed: hash them now.
        .map(({ name, email, password, passwordHash, role }) => ({
            name, email, role: role ?? 'HR Administrator',
            passwordHash: passwordHash ?? hashPassword(password ?? ''),
        }));
    // Seeded people saved before a detail existed get it filled in. Whatever
    // the visitor set themselves (including a cleared manager) is left alone.
    const seeded = new Map(seed.employees.map(e => [e.id, e]));
    const ids = new Set(db.employees.map(e => e.id));
    db.employees = db.employees.map(e => {
        const fresh = seeded.get(e.id);
        if (!fresh || fresh.firstName !== e.firstName || fresh.lastName !== e.lastName) {
            return e;
        }
        const { department, jobTitle, startDate, location, managerId, phone, personalEmail } = fresh;
        const hadDetails = e.startDate !== undefined;
        return {
            department,
            jobTitle,
            startDate,
            location,
            ...(!hadDetails && managerId && ids.has(managerId) ? { managerId } : {}),
            phone,
            personalEmail,
            ...e,
        };
    });
    return db;
}

const JOB_FIELDS = ['title', 'position', 'level', 'department', 'location', 'employmentType', 'openings', 'hiringManagerId', 'description', 'status'] as const;
const CANDIDATE_FIELDS = [
    'firstName', 'lastName', 'email', 'phone', 'position', 'level', 'source', 'jobId',
    'status', 'interviewDate', 'interviewerId', 'rating', 'feedback',
] as const;

/** Only the known fields that were sent. */
function pick(body: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
    return Object.fromEntries(fields.filter(field => field in body).map(field => [field, body[field]]));
}
const jobFields = (body: Record<string, unknown>) => pick(body, JOB_FIELDS);

function nextId(rows: { id: number }[]): number {
    return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
}

function defaultsFor(collection: Collection): Record<string, unknown> {
    switch (collection) {
        case 'employees':
            return { isAvailable: true, profilePicture: '' };
        case 'candidates':
            return { status: 'CV evaluation', offerAccepted: false, appliedAt: daysFromToday(0) };
        case 'time-off-requests':
            return { status: 'Pending' };
        case 'jobs':
            return { status: 'Open', openings: 1 };
        case 'projects':
            return { employees: [], subProjectIds: [], image: '' };
        case 'courses':
            return { mandatory: false, modules: [], description: '' };
        case 'enrollments':
            return { completedModules: 0, assignedAt: daysFromToday(0) };
        case 'stock-grants':
            return { exercisedShares: 0 };
        case 'goals':
            return { progress: 0, status: 'On track' };
        case 'salary-changes':
        case 'pay-bands':
        case 'share-prices':
        case 'review-cycles':
        case 'reviews':
        case 'journeys':
        case 'journey-tasks':
        case 'documents':
        case 'surveys':
        case 'benefit-plans':
        case 'enrollment-windows':
        case 'benefit-elections':
        case 'special-enrollments':
        case 'offers':
        case 'contracts':
            return {};
    }
}

/** Built-in accounts share the public demo password; registered ones keep only a hash. */
function passwordMatches(account: DemoAccount, password: string): boolean {
    if (!password) return false;
    if (account.passwordHash) return verifyPassword(password, account.passwordHash);
    return account.password !== undefined && account.password === password;
}

export const demoBackendInterceptor: HttpInterceptorFn = (
    req: HttpRequest<unknown>,
    next: HttpHandlerFn,
) => inject(DemoBackend).handle(req) ?? next(req);
