import { Employee } from '../infrastructure/types/employee';
import { Goal, Rating, Review, ReviewCycle, ReviewPart } from '../infrastructure/types/performance';
import { toIsoDate } from '../shared/functions/dates';

/** Stored without the derived stage. */
export type StoredReview = Omit<Review, 'stage'> & {
    /** Unshared manager's sides, by the email of whoever is writing each. Never sent to anyone else. */
    managerDrafts?: Record<string, ReviewPart>;
};

export type PerformanceData = {
    goals: Goal[];
    'review-cycles': ReviewCycle[];
    reviews: StoredReview[];
};

const HR = 'Alex Morgan';

/** Goals by person: [title, due in days, progress, status]. */
const GOALS: Record<number, [string, number, number, Goal['status']][]> = {
    1: [['Hire two senior engineers', 45, 50, 'On track'], ['Cut release time to under a day', 90, 30, 'At risk']],
    2: [['Lead the payroll integration', 60, 70, 'On track'], ['Mentor a junior engineer', 120, 40, 'On track']],
    3: [['Ship the new design system', 30, 85, 'On track']],
    4: [['Move the event pipeline to streaming', 75, 35, 'At risk'], ['Get the AWS certification', 150, 20, 'On track']],
    5: [['Automate the regression suite', 50, 60, 'On track']],
    8: [['Grow two engineers to Senior', 160, 50, 'On track'], ['Retire the legacy API', 40, 10, 'Off track']],
    11: [['Speak at an engineering meetup', 100, 100, 'Done'], ['Own on-call for Golden Gate', 70, 55, 'On track']],
    15: [['Finish the onboarding project', 20, 60, 'On track'], ['Ship a first feature to production', 45, 20, 'At risk']],
    16: [['Halve flaky tests in Hadron', 35, 80, 'On track']],
    17: [['Run quarterly access reviews on time', 25, 75, 'On track']],
    18: [['Automate the release checklist', 55, 45, 'On track']],
};

/** Ratings for the last, closed cycle, by person (missing: joined after it). */
const LAST_RATINGS: Record<number, Rating> = {
    1: 4, 2: 4, 3: 3, 4: 3, 5: 3, 7: 4, 8: 5, 9: 3, 10: 3, 11: 4, 12: 3, 16: 4, 17: 3, 18: 2,
};

/** Where each person's review stands in the open cycle; anyone not listed hasn't started. */
const CURRENT: Record<number, { self?: Rating; manager?: Rating; acknowledged?: boolean }> = {
    2: { self: 4 },
    4: { self: 3 },
    11: { self: 4 },
    8: { self: 4, manager: 5 },
    18: { self: 3, manager: 3 },
    3: { self: 3, manager: 4, acknowledged: true },
    5: { self: 3, manager: 3, acknowledged: true },
};

const words = {
    self: {
        highlights: 'Delivered what I committed to and helped the team when things slipped.',
        growth: 'Plan bigger pieces of work earlier, and share progress more often.',
    },
    manager: {
        highlights: 'Reliable delivery and a calm presence when priorities change. The team leans on them.',
        growth: 'Take the lead on one cross-team initiative next half.',
    },
};

export function createPerformanceData(employees: Employee[], today = new Date()): PerformanceData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const name = (id?: number) => {
        const person = employees.find(e => e.id === id);
        return person ? `${person.firstName} ${person.lastName}` : HR;
    };

    const goals: Goal[] = [];
    for (const [employeeId, list] of Object.entries(GOALS)) {
        if (!employees.some(e => e.id === Number(employeeId))) continue;
        for (const [title, due, progress, status] of list) {
            goals.push({
                id: goals.length + 1, employeeId: Number(employeeId), title, dueDate: iso(due), progress, status,
                updatedBy: name(Number(employeeId)), updatedAt: iso(-((goals.length * 3) % 20) - 1),
            });
        }
    }

    const cycles: ReviewCycle[] = [
        {
            id: 1, name: 'Mid-year check-in', periodStart: iso(-365), periodEnd: iso(-183),
            selfReviewDue: iso(-170), managerReviewDue: iso(-160), status: 'Closed', startedAt: iso(-185),
        },
        {
            id: 2, name: 'Year-end review', periodStart: iso(-182), periodEnd: iso(10),
            selfReviewDue: iso(7), managerReviewDue: iso(21), status: 'Open', startedAt: iso(-12),
        },
    ];

    const part = (side: 'self' | 'manager', rating: Rating, submittedAt: string, author: string): ReviewPart => ({
        rating, ...words[side], submittedAt, author,
    });

    const reviews: StoredReview[] = [];
    for (const person of employees) {
        const started = person.startDate ?? iso(0);
        const reviewerId = person.managerId ?? undefined;
        const last = LAST_RATINGS[person.id];
        if (last && started <= cycles[0].periodEnd) {
            reviews.push({
                id: reviews.length + 1, cycleId: 1, employeeId: person.id, ...(reviewerId ? { reviewerId } : {}),
                self: part('self', last, iso(-172), name(person.id)),
                manager: part('manager', last, iso(-162), name(reviewerId)),
                acknowledgedAt: iso(-158),
            });
        }
        if (started <= cycles[1].periodEnd) {
            const now = CURRENT[person.id] ?? {};
            reviews.push({
                id: reviews.length + 1, cycleId: 2, employeeId: person.id, ...(reviewerId ? { reviewerId } : {}),
                ...(now.self ? { self: part('self', now.self, iso(-4), name(person.id)) } : {}),
                ...(now.manager ? { manager: part('manager', now.manager, iso(-2), name(reviewerId)) } : {}),
                ...(now.acknowledged ? { acknowledgedAt: iso(-1) } : {}),
            });
        }
    }

    return { goals, 'review-cycles': cycles, reviews };
}
