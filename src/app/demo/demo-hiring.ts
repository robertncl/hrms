import { Candidate } from '../infrastructure/types/candidate';
import { Employee } from '../infrastructure/types/employee';
import { Contract, Job, Offer } from '../infrastructure/types/hiring';
import { toIsoDate } from '../shared/functions/dates';
import { nextWorkingDay } from '../shared/functions/leave';

export type HiringData = {
    jobs: Job[];
    offers: Offer[];
    contracts: Contract[];
};

/** Mason Tanaka is contract staff: no salary, benefits, reviews or paid leave. */
export const CONTRACTOR_IDS: readonly number[] = [10];

const HR = 'Alex Morgan';
const RECRUITER = 'Priya Shah';

/** The seeded candidates' jobs and where they came from. */
export const CANDIDATE_JOBS: Record<number, Pick<Candidate, 'jobId' | 'source'>> = {
    1: { jobId: 1, source: 'Job board' }, 2: { jobId: 4, source: 'Agency' }, 3: { jobId: 3, source: 'Company site' },
    4: { jobId: 2, source: 'Agency' }, 5: { jobId: 5, source: 'Approached by us' }, 6: { jobId: 6, source: 'Job board' },
    7: { jobId: 4, source: 'Agency' }, 8: { jobId: 1, source: 'Referral' }, 9: { jobId: 7, source: 'Company site' },
    10: { jobId: 2, source: 'Job board' }, 11: { jobId: 2, source: 'Agency' },
};

/**
 * Seven jobs, two of them contract. Kenji's offer waits for HR, Ines has a
 * contract offer to answer, and Nora has accepted hers. Mason's second
 * contract runs out in just over three weeks.
 */
export function createHiringData(employees: Employee[], today = new Date()): HiringData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const job = (id: number, title: string, rest: Omit<Job, 'id' | 'title' | 'status' | 'createdBy' | 'openings'> & Partial<Job>): Job =>
        ({ openings: 1, status: 'Open', createdBy: RECRUITER, ...rest, id, title });
    const jobs: Job[] = [
        job(1, 'Senior Software Engineer', { position: 'Developer', level: 'Senior', department: 'Engineering', location: 'London', employmentType: 'Permanent', openings: 2, hiringManagerId: 1, createdAt: iso(-40), description: 'Own a service end to end and mentor two engineers.' }),
        job(2, 'Platform Engineer', { position: 'Developer', level: 'Middle', department: 'Engineering', location: 'Berlin', employmentType: 'Contract', openings: 2, hiringManagerId: 1, createdAt: iso(-32), description: 'Six months moving our pipelines to the new platform.' }),
        job(3, 'Product Designer', { position: 'Designer', level: 'Middle', department: 'Design', location: 'London', employmentType: 'Permanent', hiringManagerId: 7, createdAt: iso(-14) }),
        job(4, 'Test Automation Engineer', { position: 'QA', level: 'Senior', department: 'Quality', location: 'Remote', employmentType: 'Contract', hiringManagerId: 7, createdAt: iso(-21) }),
        job(5, 'Senior Delivery Manager', { position: 'Manager', level: 'Senior', department: 'Delivery', location: 'London', employmentType: 'Permanent', hiringManagerId: 1, createdAt: iso(-16) }),
        job(6, 'Junior Software Engineer', { position: 'Developer', level: 'Junior', department: 'Engineering', location: 'Lisbon', employmentType: 'Permanent', hiringManagerId: 8, createdAt: iso(-20) }),
        job(7, 'Junior Product Designer', { position: 'Designer', level: 'Junior', department: 'Design', location: 'London', employmentType: 'Permanent', hiringManagerId: 7, createdAt: iso(-35) }),
        job(8, 'QA Lead', { position: 'QA', level: 'Lead', department: 'Quality', location: 'Lisbon', employmentType: 'Permanent', hiringManagerId: 7, createdAt: iso(-3), status: 'Draft' }),
    ];
    const kenjiStart = nextWorkingDay(iso(32), 'London');
    const inesStart = nextWorkingDay(iso(12), 'Berlin');
    const offers: Offer[] = [
        {
            id: 1, candidateId: 9, candidateName: 'Nora Fitzgerald', status: 'Accepted', employmentType: 'Permanent',
            title: 'Junior Product Designer', department: 'Design', location: 'London', managerId: 7, startDate: nextWorkingDay(iso(11), 'London'),
            currency: 'GBP', baseSalary: 39_000, probationMonths: 3, noticeWeeks: 4, expiresAt: iso(1),
            createdBy: RECRUITER, createdAt: iso(-9), approvedBy: HR, approvedAt: iso(-8), sentAt: iso(-8), answeredAt: iso(-5),
        },
        {
            id: 2, candidateId: 8, candidateName: 'Kenji Watanabe', status: 'Awaiting approval', employmentType: 'Permanent',
            title: 'Senior Software Engineer', department: 'Engineering', location: 'London', managerId: 1, startDate: kenjiStart,
            currency: 'GBP', baseSalary: 97_000, probationMonths: 3, noticeWeeks: 8, expiresAt: iso(10),
            note: 'Slightly over the band: there is a competing offer.', createdBy: 'Olivia Bennett', createdAt: iso(-1),
        },
        {
            id: 3, candidateId: 11, candidateName: 'Ines Carvalho', status: 'Sent', employmentType: 'Contract',
            title: 'Platform Engineer', department: 'Engineering', location: 'Berlin', managerId: 1, startDate: inesStart,
            endDate: iso(12 + 182), currency: 'EUR', rate: 520, rateUnit: 'Day', engagement: 'Agency', company: 'Northlight Talent',
            noticeWeeks: 2, expiresAt: iso(4), createdBy: RECRUITER, createdAt: iso(-4), approvedBy: HR, approvedAt: iso(-3), sentAt: iso(-3),
        },
    ];
    const contracts: Contract[] = [];
    if (employees.some(e => e.id === 10)) {
        const terms = { employeeId: 10, engagement: 'Own company', company: 'Tanaka Testing Ltd', noticeWeeks: 2, rateUnit: 'Day', currency: 'GBP', createdBy: HR } as const;
        contracts.push(
            { id: 1, ...terms, startDate: iso(-670), endDate: iso(-306), rate: 340, createdAt: iso(-680) },
            { id: 2, ...terms, startDate: iso(-305), endDate: iso(24), rate: 365, createdAt: iso(-320) },
        );
    }
    return { jobs, offers, contracts };
}
