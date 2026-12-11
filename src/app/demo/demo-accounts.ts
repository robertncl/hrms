// Type-only: nothing from demo-data.ts (the seed data) is loaded at runtime.
import type { BuiltInDemoAccount } from './demo-data';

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
export const emailName = (firstName: string, lastName: string) => {
    const slug = (part: string) => part.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    return `${slug(firstName)}.${slug(lastName)}`;
};

/** Company email from a person's name, e.g. "James O'Connor" -> james.oconnor@acme.com. */
export function workEmail(firstName: string, lastName: string): string {
    return `${emailName(firstName, lastName)}@${DEMO_DOMAIN}`;
}
