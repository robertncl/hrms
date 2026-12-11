import { Candidate } from '../infrastructure/types/candidate';
import { Course, Enrollment } from '../infrastructure/types/course';
import { Department, Employee } from '../infrastructure/types/employee';
import { ALL_PERMISSION_NAMES, Permissions } from '../infrastructure/types/permissions';
import { Project } from '../infrastructure/types/project';
import { TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { User } from '../infrastructure/types/user';
import { nextWorkingDay } from '../shared/functions/leave';
import { CompensationData, createCompensationData } from './demo-compensation';
import { PerformanceData, createPerformanceData } from './demo-performance';
import { JourneyData, createJourneyData } from './demo-journeys';
import { seedAuditLog } from './demo-audit';
import { DocumentData, createDocumentData } from './demo-documents';
import { SurveyData, createSurveyData } from './demo-surveys';
import { BenefitData, createBenefitData } from './demo-benefits';
import { AuditEntry } from '../infrastructure/types/audit';

export type DemoRole = 'HR Administrator' | 'Team Lead' | 'Recruiter' | 'Learning Coordinator' | 'Employee';

/** A sign-in. Permissions are never stored: they always come from the role. */
export type DemoAccount = User & {
    role: DemoRole;
    /** Registered accounts keep only a salted hash (see password-hash.ts). */
    passwordHash?: string;
    /** Built-in accounts only: their password is public, on the sign-in page. */
    password?: string;
};

/** A built-in demo account, with a line for the sign-in page saying what it is for. */
export type BuiltInDemoAccount = DemoAccount & { password: string; summary: string };

export type DemoDatabase = {
    /** Accounts created on the registration page. Built-in accounts live in code. */
    users: DemoAccount[];
    employees: Employee[];
    projects: Project[];
    candidates: Candidate[];
    'time-off-requests': TimeOffRequest[];
    courses: Course[];
    /** Stored without the derived status/progress fields. */
    enrollments: StoredEnrollment[];
    /** Append-only: written by the API, never through the REST routes. */
    'audit-log': AuditEntry[];
} & CompensationData & PerformanceData & JourneyData & DocumentData & SurveyData & BenefitData;

export type StoredEnrollment = Omit<Enrollment, 'status' | 'progress'>;

/** What each kind of user may do. Everyone signed in can see People. */
export const ROLE_PERMISSIONS: Record<DemoRole, Permissions[]> = {
    'HR Administrator': ALL_PERMISSION_NAMES,
    // No OrgWideAccess: a lead approves, edits and assigns only within their own reporting line.
    'Team Lead': ['ViewEmployees', 'EditEmployeeGeneralDetails', 'ApproveTimeOff', 'ManageHiring', 'AssignTraining', 'ViewCompensation', 'ReviewPerformance'],
    Recruiter: ['ViewEmployees', 'CreateEmployee', 'ManageHiring', 'ManageJourneys'],
    'Learning Coordinator': ['ViewEmployees', 'AssignTraining', 'ManageCourses', 'OrgWideAccess'],
    Employee: ['ViewEmployees'],
};

/**
 * Every permission spelled out, true or false, so a sign-in never inherits a
 * permission left over from a previous one.
 */
export function permissionsFor(role: string): Record<Permissions, boolean> {
    const granted = new Set(ROLE_PERMISSIONS[role as DemoRole] ?? ROLE_PERMISSIONS.Employee);
    return Object.fromEntries(ALL_PERMISSION_NAMES.map(name => [name, granted.has(name)])) as Record<Permissions, boolean>;
}

export const DEMO_PASSWORD = 'demo';
export const DEMO_DOMAIN = 'acme.com';
/** Where the demo accounts lived before the ACME People rebrand. */
export const LEGACY_DEMO_DOMAIN = 'hrms.demo';

export const DEMO_ACCOUNTS: BuiltInDemoAccount[] = [
    {
        name: 'Alex Morgan',
        email: 'admin@acme.com',
        role: 'HR Administrator',
        password: DEMO_PASSWORD,
        summary: 'Everything, including private details, pay and equity, and removing people.',
    },
    {
        name: 'Olivia Bennett',
        email: 'lead@acme.com',
        role: 'Team Lead',
        employeeId: 1,
        password: DEMO_PASSWORD,
        summary: 'For her own team: approves time off, edits roles, assigns training, writes reviews, sees pay and proposes raises. Also runs hiring.',
    },
    {
        name: 'Priya Shah',
        email: 'recruiter@acme.com',
        role: 'Recruiter',
        password: DEMO_PASSWORD,
        summary: 'Runs the hiring board, adds new hires to People and runs onboarding and offboarding.',
    },
    {
        name: 'Jordan Ellis',
        email: 'learning@acme.com',
        role: 'Learning Coordinator',
        password: DEMO_PASSWORD,
        summary: 'Owns the course catalog and assigns training.',
    },
    {
        name: 'Charlotte Dubois',
        email: 'employee@acme.com',
        role: 'Employee',
        employeeId: 15,
        password: DEMO_PASSWORD,
        summary: 'Self-service: books her own time off, works through her own training, sets her goals, writes her self review and sees her own pay.',
    },
];

/** "James O'Connor" -> "james.oconnor": the local part of an email address. */
const emailName = (firstName: string, lastName: string) => {
    const slug = (part: string) => part.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    return `${slug(firstName)}.${slug(lastName)}`;
};

/** Company email from a person's name, e.g. "James O'Connor" -> james.oconnor@acme.com. */
export function workEmail(firstName: string, lastName: string): string {
    return `${emailName(firstName, lastName)}@${DEMO_DOMAIN}`;
}

/** ISO date (yyyy-mm-dd) `offset` days from today, so the demo always looks current. */
export function daysFromToday(offset: number, today = new Date()): string {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

type EmployeeDetails = {
    department: Department;
    jobTitle: string;
    /** Days ago they started. */
    startedDaysAgo: number;
    location: NonNullable<Employee['location']>;
    managerId?: number;
};

const employee = (
    id: number,
    firstName: string,
    lastName: string,
    position: Employee['position'],
    level: Employee['level'],
    details: EmployeeDetails,
    today: Date,
): Employee => {
    return {
        id,
        firstName,
        lastName,
        email: workEmail(firstName, lastName),
        position,
        level,
        // The API derives this from approved time off; the seed value is a fallback.
        isAvailable: true,
        profilePicture: '',
        department: details.department,
        jobTitle: details.jobTitle,
        startDate: daysFromToday(-details.startedDaysAgo, today),
        location: details.location,
        ...(details.managerId ? { managerId: details.managerId } : {}),
        // 020 7946 0xxx is Ofcom's range reserved for fiction.
        phone: `+44 20 7946 0${String(100 + id).padStart(3, '0')}`,
        personalEmail: `${emailName(firstName, lastName)}@example.com`,
    };
};

export function createDemoDatabase(today = new Date()): DemoDatabase {
    const day = (offset: number) => daysFromToday(offset, today);
    // One-day absences are moved off weekends and public holidays, where they would cost no leave.
    const workday = (offset: number, location: string) => nextWorkingDay(day(offset), location);

    const person = (
        id: number,
        firstName: string,
        lastName: string,
        position: Employee['position'],
        level: Employee['level'],
        details: EmployeeDetails,
    ) => employee(id, firstName, lastName, position, level, details, today);

    const db: Omit<DemoDatabase, keyof CompensationData | keyof PerformanceData | keyof JourneyData | keyof DocumentData | keyof SurveyData | keyof BenefitData | 'audit-log'> = {
        users: [],
        // Two reporting lines: Olivia Bennett heads Engineering, with Evelyn Kim's
        // Delivery team under her; Sophia Lindqvist heads Design and Quality.
        employees: [
            person(1, 'Olivia', 'Bennett', 'Manager', 'Lead', { department: 'Engineering', jobTitle: 'Head of Engineering', startedDaysAgo: 2240, location: 'London' }),
            person(2, 'Liam', 'Chen', 'Developer', 'Senior', { department: 'Engineering', jobTitle: 'Senior Software Engineer', startedDaysAgo: 1530, location: 'London', managerId: 1 }),
            person(3, 'Ava', 'Patel', 'Designer', 'Senior', { department: 'Design', jobTitle: 'Senior Product Designer', startedDaysAgo: 1260, location: 'London', managerId: 7 }),
            person(4, 'Noah', 'Kowalski', 'Developer', 'Middle', { department: 'Engineering', jobTitle: 'Software Engineer', startedDaysAgo: 975, location: 'Berlin', managerId: 1 }),
            person(5, 'Mia', 'Okafor', 'QA', 'Senior', { department: 'Quality', jobTitle: 'Senior QA Engineer', startedDaysAgo: 1830, location: 'Lisbon', managerId: 7 }),
            person(6, 'Ethan', 'Novak', 'Developer', 'Junior', { department: 'Engineering', jobTitle: 'Junior Software Engineer', startedDaysAgo: 270, location: 'Berlin', managerId: 1 }),
            person(7, 'Sophia', 'Lindqvist', 'Manager', 'Senior', { department: 'Design', jobTitle: 'Head of Design and Quality', startedDaysAgo: 2010, location: 'London' }),
            person(8, 'Lucas', 'Moreau', 'Developer', 'Lead', { department: 'Engineering', jobTitle: 'Lead Software Engineer', startedDaysAgo: 1826, location: 'Lisbon', managerId: 1 }),
            person(9, 'Isabella', 'Rossi', 'Designer', 'Middle', { department: 'Design', jobTitle: 'Product Designer', startedDaysAgo: 730, location: 'Remote', managerId: 7 }),
            person(10, 'Mason', 'Tanaka', 'QA', 'Middle', { department: 'Quality', jobTitle: 'QA Engineer', startedDaysAgo: 670, location: 'London', managerId: 7 }),
            person(11, 'Amelia', 'García', 'Developer', 'Senior', { department: 'Engineering', jobTitle: 'Senior Software Engineer', startedDaysAgo: 1095, location: 'Lisbon', managerId: 1 }),
            person(12, 'Elijah', 'Schmidt', 'Developer', 'Middle', { department: 'Engineering', jobTitle: 'Software Engineer', startedDaysAgo: 820, location: 'Berlin', managerId: 1 }),
            person(13, 'Harper', 'Nguyen', 'Designer', 'Junior', { department: 'Design', jobTitle: 'Junior Product Designer', startedDaysAgo: 210, location: 'London', managerId: 7 }),
            person(14, 'James', "O'Connor", 'QA', 'Junior', { department: 'Quality', jobTitle: 'Junior QA Engineer', startedDaysAgo: 150, location: 'Remote', managerId: 7 }),
            person(15, 'Charlotte', 'Dubois', 'Developer', 'Junior', { department: 'Engineering', jobTitle: 'Junior Software Engineer', startedDaysAgo: 42, location: 'London', managerId: 1 }),
            person(16, 'Benjamin', 'Haddad', 'Developer', 'Senior', { department: 'Engineering', jobTitle: 'Senior Software Engineer', startedDaysAgo: 1460, location: 'London', managerId: 1 }),
            person(17, 'Evelyn', 'Kim', 'Manager', 'Middle', { department: 'Delivery', jobTitle: 'Delivery Manager', startedDaysAgo: 490, location: 'Remote', managerId: 1 }),
            person(18, 'Henry', 'Silva', 'Developer', 'Middle', { department: 'Delivery', jobTitle: 'Release Engineer', startedDaysAgo: 610, location: 'Lisbon', managerId: 17 }),
        ],
        projects: [
            {
                id: 1,
                name: 'Dark Side of the Moon',
                description:
                    'Self-service analytics platform that surfaces workforce trends — attrition, ' +
                    'hiring velocity and engagement — for every team lead.',
                image: 'assets/images/dark-side-of-the-moon.jpg',
                employees: [1, 2, 3, 6, 10],
                subProjectIds: [5],
            },
            {
                id: 2,
                name: 'Golden Gate',
                description:
                    'Integration gateway that connects payroll, benefits and identity providers ' +
                    'through one audited API.',
                image: 'assets/images/golden-gate-bridge.jpg',
                employees: [7, 8, 11, 14],
                subProjectIds: [],
            },
            {
                id: 3,
                name: 'Hadron',
                description:
                    'High-throughput event pipeline that processes time tracking and access logs ' +
                    'in near real time.',
                image: 'assets/images/hadron-collider.jpg',
                employees: [4, 12, 15, 16, 5],
                subProjectIds: [],
            },
            {
                id: 4,
                name: 'The Wall',
                description:
                    'Company-wide security hardening: single sign-on, device posture checks and ' +
                    'role-based access reviews.',
                image: 'assets/images/the-wall.avif',
                employees: [17, 18, 9, 13],
                subProjectIds: [6],
            },
            {
                id: 5,
                name: 'Moon Lander',
                description: 'Executive dashboards and scheduled reports built on the analytics platform.',
                image: 'assets/images/dark-side-of-the-moon.jpg',
                employees: [2, 3],
                subProjectIds: [],
            },
            {
                id: 6,
                name: 'Brick by Brick',
                description: 'Quarterly access reviews and automated offboarding checklists.',
                image: 'assets/images/the-wall.avif',
                employees: [18, 13],
                subProjectIds: [],
            },
        ],
        candidates: [
            { id: 1, firstName: 'Zoe', lastName: 'Martins', email: 'zoe.martins@mail.demo', position: 'Developer', level: 'Senior', status: 'CV evaluation', offerAccepted: false, appliedAt: day(-2) },
            { id: 2, firstName: 'Daniel', lastName: 'Ivanov', email: 'daniel.ivanov@mail.demo', position: 'QA', level: 'Middle', status: 'CV evaluation', offerAccepted: false, appliedAt: day(-1) },
            { id: 3, firstName: 'Priya', lastName: 'Raman', email: 'priya.raman@mail.demo', position: 'Designer', level: 'Middle', status: 'CV evaluation', offerAccepted: false, appliedAt: day(-4) },
            { id: 4, firstName: 'Marcus', lastName: 'Webb', email: 'marcus.webb@mail.demo', position: 'Developer', level: 'Middle', status: 'Interview preparation', offerAccepted: false, appliedAt: day(-9) },
            { id: 5, firstName: 'Leila', lastName: 'Haddad', email: 'leila.haddad@mail.demo', position: 'Manager', level: 'Senior', status: 'Interview preparation', offerAccepted: false, appliedAt: day(-11) },
            { id: 6, firstName: 'Tomás', lastName: 'Herrera', email: 'tomas.herrera@mail.demo', position: 'Developer', level: 'Junior', status: 'Interview Feedback', offerAccepted: false, appliedAt: day(-15), interviewDate: day(-2), interviewerId: 8 },
            { id: 7, firstName: 'Hannah', lastName: 'Becker', email: 'hannah.becker@mail.demo', position: 'QA', level: 'Senior', status: 'Interview Feedback', offerAccepted: false, appliedAt: day(-18), interviewDate: day(-3), interviewerId: 5 },
            { id: 8, firstName: 'Kenji', lastName: 'Watanabe', email: 'kenji.watanabe@mail.demo', position: 'Developer', level: 'Senior', status: 'Approved', offerAccepted: false, appliedAt: day(-25), interviewDate: day(-10), interviewerId: 2, rating: 5, feedback: 'Excellent system design round; strong mentoring instincts.' },
            { id: 9, firstName: 'Nora', lastName: 'Fitzgerald', email: 'nora.fitzgerald@mail.demo', position: 'Designer', level: 'Junior', status: 'Approved', offerAccepted: true, appliedAt: day(-30), interviewDate: day(-14), interviewerId: 3, rating: 4, feedback: 'Thoughtful portfolio, great accessibility awareness.' },
            { id: 10, firstName: 'Omar', lastName: 'Saleh', email: 'omar.saleh@mail.demo', position: 'Developer', level: 'Middle', status: 'Rejected', offerAccepted: false, appliedAt: day(-20), interviewDate: day(-8), interviewerId: 11, rating: 2, feedback: 'Struggled with the debugging exercise.' },
        ],
        'time-off-requests': [
            { id: 1, employeeId: 4, startDate: day(-3), endDate: day(4), type: 'Vacation', status: 'Approved', comment: 'Family trip to Lisbon' },
            { id: 2, employeeId: 9, startDate: day(-1), endDate: day(1), type: 'Sick Leave', status: 'Approved', comment: 'Flu' },
            { id: 3, employeeId: 16, startDate: day(-20), endDate: day(70), type: 'Paternity Leave', status: 'Approved' },
            { id: 4, employeeId: 2, startDate: day(6), endDate: day(10), type: 'Vacation', status: 'Pending', comment: 'Hiking week' },
            { id: 5, employeeId: 11, startDate: workday(12, 'Lisbon'), endDate: workday(12, 'Lisbon'), type: 'Other', status: 'Pending', comment: 'Moving house' },
            { id: 6, employeeId: 13, startDate: day(3), endDate: day(5), type: 'Vacation', status: 'Pending' },
            { id: 7, employeeId: 5, startDate: day(20), endDate: day(30), type: 'Vacation', status: 'Pending', comment: 'Wedding and honeymoon' },
            { id: 8, employeeId: 18, startDate: day(8), endDate: day(9), type: 'Other', status: 'Rejected', comment: 'Conference — overlaps release' },
            { id: 9, employeeId: 6, startDate: day(-14), endDate: day(-10), type: 'Vacation', status: 'Approved' },
            { id: 10, employeeId: 10, startDate: workday(-7, 'London'), endDate: workday(-7, 'London'), type: 'Sick Leave', status: 'Approved' },
            { id: 11, employeeId: 7, startDate: day(15), endDate: day(19), type: 'Vacation', status: 'Approved', comment: 'Ski trip' },
            { id: 12, employeeId: 17, startDate: day(40), endDate: day(130), type: 'Maternity Leave', status: 'Pending' },
            // Charlotte (the Employee demo account) has a request waiting on her lead.
            { id: 13, employeeId: 15, startDate: day(24), endDate: day(26), type: 'Vacation', status: 'Pending', comment: "Cousin's wedding in Lyon" },
        ],
        courses: DEMO_COURSES.map(course => ({ ...course, modules: [...course.modules] })),
        enrollments: createDemoEnrollments(today),
    };
    return {
        ...db,
        ...createCompensationData(db.employees, today),
        ...createPerformanceData(db.employees, today),
        ...createJourneyData(db.employees, today),
        ...createDocumentData(db.employees, today),
        ...createSurveyData(db.employees, today),
        ...createBenefitData(db.employees, today),
        'audit-log': seedAuditLog(today),
    };
}

export const DEMO_COURSES: Course[] = [
    {
        id: 1,
        title: 'Welcome to the Company',
        category: 'Onboarding',
        format: 'Self-paced',
        durationHours: 2,
        description: 'Everything you need for your first weeks: who we are, how we work and where to find help.',
        mandatory: true,
        modules: ['Our mission and values', 'How we work', 'Tools and accounts', 'Benefits overview'],
    },
    {
        id: 2,
        title: 'Information Security Essentials',
        category: 'Compliance',
        format: 'Video',
        durationHours: 1.5,
        description: 'Spot phishing, protect your accounts and devices, and know what to do when something looks wrong.',
        mandatory: true,
        modules: ['Recognising phishing', 'Passwords and MFA', 'Securing your devices', 'Reporting an incident'],
    },
    {
        id: 3,
        title: 'Respect at Work',
        category: 'Compliance',
        format: 'Video',
        durationHours: 1,
        description: 'What a respectful workplace looks like, how to recognise harassment and how to speak up safely.',
        mandatory: true,
        modules: ['A respectful workplace', 'Recognising harassment', 'Speaking up'],
    },
    {
        id: 4,
        title: 'Data Privacy in Practice',
        category: 'Compliance',
        format: 'Self-paced',
        durationHours: 1,
        description: 'Handle personal data lawfully, answer data subject requests and respond to a breach.',
        mandatory: false,
        modules: ['Personal data basics', 'Lawful processing', 'Data subject requests', 'Handling a breach'],
    },
    {
        id: 5,
        title: 'Modern Angular in Depth',
        category: 'Technical',
        format: 'Workshop',
        durationHours: 12,
        description: 'Hands-on workshop on signals, change detection, routing, forms and testing in current Angular.',
        mandatory: false,
        modules: ['Signals and resources', 'Change detection', 'Routing and lazy loading', 'Reactive forms', 'Testing components'],
    },
    {
        id: 6,
        title: 'Accessible Design Fundamentals',
        category: 'Technical',
        format: 'Self-paced',
        durationHours: 4,
        description: 'Design and build interfaces everyone can use, from colour contrast to screen reader support.',
        mandatory: false,
        modules: ['WCAG overview', 'Colour and contrast', 'Keyboard and focus', 'Screen readers'],
    },
    {
        id: 7,
        title: 'Leading High-Performing Teams',
        category: 'Leadership',
        format: 'Workshop',
        durationHours: 8,
        description: 'Practical leadership: set direction, give feedback that lands, delegate well and grow your people.',
        mandatory: false,
        modules: ['Setting direction', 'Feedback that lands', 'Delegation', 'Effective one-to-ones', 'Growing your people'],
    },
    {
        id: 8,
        title: 'Clear Communication',
        category: 'Soft skills',
        format: 'Video',
        durationHours: 3,
        description: 'Listen actively, write clearly and present with confidence.',
        mandatory: false,
        modules: ['Active listening', 'Writing clearly', 'Presenting with confidence'],
    },
];

/** Seed enrollments: everyone has the mandatory courses, plus role-relevant electives. */
function createDemoEnrollments(today: Date): StoredEnrollment[] {
    const day = (offset: number) => daysFromToday(offset, today);
    const moduleCount = new Map(DEMO_COURSES.map(c => [c.id, c.modules.length]));
    const enrollments: StoredEnrollment[] = [];
    const enroll = (courseId: number, employeeId: number, completedModules: number, dueOffset?: number) => {
        const done = completedModules >= moduleCount.get(courseId)!;
        enrollments.push({
            id: enrollments.length + 1,
            courseId,
            employeeId,
            assignedAt: day(-60 + employeeId),
            ...(dueOffset === undefined ? {} : { dueDate: day(dueOffset) }),
            completedModules,
            ...(done ? { completedAt: day(-40 + employeeId) } : {}),
        });
    };

    // [completed modules, due in days] per employee id, for each mandatory course.
    const welcome: Record<number, [number, number]> = { 14: [3, -2], 15: [2, 5] };
    const security: Record<number, [number, number]> = { 3: [2, 10], 6: [0, 10], 9: [1, -4], 12: [3, 10], 15: [0, -1], 18: [2, 10] };
    const respect: Record<number, [number, number]> = { 11: [1, 21], 12: [0, 21], 14: [0, 21], 15: [1, 21], 16: [0, 21], 17: [2, 21], 18: [0, 21] };
    for (let employeeId = 1; employeeId <= 18; employeeId++) {
        const [w, wDue] = welcome[employeeId] ?? [4, -20];
        enroll(1, employeeId, w, wDue);
        const [s, sDue] = security[employeeId] ?? [4, -10];
        enroll(2, employeeId, s, sDue);
        const [r, rDue] = respect[employeeId] ?? [3, 21];
        enroll(3, employeeId, r, rDue);
    }

    // Electives: [course, employee, completed modules, due in days]
    const electives: [number, number, number, number?][] = [
        [4, 7, 4, 30], [4, 17, 2, 30], [4, 1, 0, 30],
        [5, 2, 5, 45], [5, 8, 3, 45], [5, 11, 1, 45], [5, 12, 0, 45], [5, 15, 2, 45],
        [6, 3, 4, 60], [6, 9, 1, 60], [6, 13, 2, 60], [6, 5, 0, 60],
        [7, 1, 5, 40], [7, 7, 2, 40], [7, 17, 0, 40], [7, 8, 1, 40],
        [8, 4, 3], [8, 10, 1], [8, 14, 0],
    ];
    for (const [courseId, employeeId, completed, due] of electives) {
        enroll(courseId, employeeId, completed, due);
    }
    return enrollments;
}
