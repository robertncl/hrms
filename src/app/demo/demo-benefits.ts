import { Employee } from '../infrastructure/types/employee';
import { BenefitElection, BenefitPlan, Coverage, Dependant, EnrollmentWindow, MonthlyCost, SpecialEnrollment } from '../infrastructure/types/benefits';
import { firstOfNextMonth, toIsoDate } from '../shared/functions/dates';

export type BenefitData = {
    'benefit-plans': BenefitPlan[];
    'enrollment-windows': EnrollmentWindow[];
    'benefit-elections': BenefitElection[];
    'special-enrollments': SpecialEnrollment[];
};

/** Prices in pounds a month, [what the person pays, what ACME pays] per coverage; euros follow at 1.15. */
type Prices = Partial<Record<Coverage, [number, number]>>;
const priced = (gbp: Prices): BenefitPlan['monthly'] => {
    const to = (rate: number) => Object.fromEntries(Object.entries(gbp).map(([c, [e, r]]) => [c, { employee: Math.round(e * rate), employer: Math.round(r * rate) } as MonthlyCost]));
    return { GBP: to(1), EUR: to(1.15) };
};

export function createBenefitPlans(): BenefitPlan[] {
    return [
        { id: 1, category: 'Health', name: 'Essential health', provider: 'Meridian Health', summary: 'Hospital and specialist care. Free for you; add family at cost.',
            monthly: priced({ 'Just me': [0, 92], 'Me and partner': [48, 92], 'Me and children': [36, 92], Family: [84, 92] }) },
        { id: 2, category: 'Health', name: 'Comprehensive health', provider: 'Meridian Health', summary: 'Everything in Essential, plus outpatient, therapy and dental accidents.',
            monthly: priced({ 'Just me': [28, 92], 'Me and partner': [96, 92], 'Me and children': [72, 92], Family: [150, 92] }) },
        { id: 3, category: 'Dental', name: 'Dental', provider: 'Brightsmile Dental', summary: 'Check-ups, hygienist and 80% of treatment costs.',
            monthly: priced({ 'Just me': [9, 0], 'Me and partner': [18, 0], 'Me and children': [15, 0], Family: [26, 0] }) },
        { id: 4, category: 'Vision', name: 'Vision', provider: 'ClearView', summary: 'Eye tests and £150 a year towards glasses or lenses.',
            monthly: priced({ 'Just me': [4, 0], 'Me and partner': [8, 0], 'Me and children': [7, 0], Family: [12, 0] }) },
        { id: 5, category: 'Life cover', name: 'Life cover, 2× salary', provider: 'Steadfast Life', summary: 'Paid by ACME for everyone.',
            monthly: priced({ 'Just me': [0, 6] }) },
        { id: 6, category: 'Life cover', name: 'Life cover, 4× salary', provider: 'Steadfast Life', summary: 'Double the cover; you pay the difference.',
            monthly: priced({ 'Just me': [7, 6] }) },
        { id: 7, category: 'Pension', name: 'ACME pension', provider: 'Northgate Pensions', summary: 'Put in 3–10% of your salary; ACME matches up to 5%.',
            pension: { minPercent: 3, maxPercent: 10, employerMatchUpTo: 5 } },
    ];
}

/** Families on file, so coverage that needs dependants has them. */
const FAMILIES: Record<number, { coverage: Coverage; dependants: Dependant[] }> = {
    1: { coverage: 'Family', dependants: [
        { name: 'Sam Bennett', relationship: 'Partner', dateOfBirth: '1984-06-02' },
        { name: 'Ruby Bennett', relationship: 'Child', dateOfBirth: '2015-03-14' },
        { name: 'Theo Bennett', relationship: 'Child', dateOfBirth: '2018-09-30' }] },
    2: { coverage: 'Me and partner', dependants: [{ name: 'Mei Chen', relationship: 'Partner', dateOfBirth: '1991-11-20' }] },
    16: { coverage: 'Me and children', dependants: [{ name: 'Yusuf Haddad', relationship: 'Child', dateOfBirth: '2026-08-01' }] },
};

export function createBenefitData(employees: Employee[], today = new Date()): BenefitData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const closes = iso(9);
    const effectiveFrom = firstOfNextMonth(closes);
    const year = effectiveFrom.slice(0, 4);
    const windows: EnrollmentWindow[] = [
        { id: 1, name: `${Number(year) - 1} open enrollment`, opensAt: iso(-370), closesAt: iso(-356), effectiveFrom: iso(-340) },
        { id: 2, name: `${year} open enrollment`, opensAt: iso(-5), closesAt: closes, effectiveFrom },
    ];

    const elections: BenefitElection[] = [];
    const add = (e: Omit<BenefitElection, 'id'>) => elections.push({ id: elections.length + 1, ...e });
    for (const person of employees) {
        if (!person.startDate) continue;
        const joinedLately = person.startDate > iso(-340);
        const from = joinedLately ? person.startDate : iso(-340);
        const reason = joinedLately ? 'New joiner' : windows[0].name;
        const base = { employeeId: person.id, effectiveFrom: from, submittedAt: from, reason };
        const family = FAMILIES[person.id];
        add({ ...base, category: 'Health', planId: family ? 2 : 1, coverage: family?.coverage ?? 'Just me', ...(family ? { dependants: family.dependants } : {}) });
        add({ ...base, category: 'Pension', planId: 7, coverage: 'Just me', pensionPercent: 3 + (person.id % 6) });
        add({ ...base, category: 'Life cover', planId: person.id % 4 === 0 ? 6 : 5, coverage: 'Just me' });
        // Charlotte hasn't got round to dental or vision yet; everyone else has decided.
        if (person.id === 15) continue;
        if (person.id % 2 === 0) add({ ...base, category: 'Dental', planId: 3, coverage: family?.coverage ?? 'Just me', ...(family ? { dependants: family.dependants } : {}) });
        else add({ ...base, category: 'Dental' });
        if (person.id % 3 === 0) add({ ...base, category: 'Vision', planId: 4, coverage: 'Just me' });
        else add({ ...base, category: 'Vision' });
    }
    // Some have already chosen for next year: Liam moves his family onto Comprehensive dental, Ava raises her pension.
    const next = (employeeId: number, e: Partial<BenefitElection> & Pick<BenefitElection, 'category'>) => {
        if (employees.some(p => p.id === employeeId)) add({ employeeId, effectiveFrom, submittedAt: iso(-2), reason: windows[1].name, ...e });
    };
    next(3, { category: 'Pension', planId: 7, coverage: 'Just me', pensionPercent: 8 });
    next(5, { category: 'Vision', planId: 4, coverage: 'Just me' });
    next(7, { category: 'Life cover', planId: 6, coverage: 'Just me' });
    next(11, { category: 'Health', planId: 2, coverage: 'Just me' });

    return { 'benefit-plans': createBenefitPlans(), 'enrollment-windows': windows, 'benefit-elections': elections, 'special-enrollments': [] };
}
