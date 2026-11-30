import { Employee } from '../infrastructure/types/employee';
import { DocumentRecord } from '../infrastructure/types/document';
import { toIsoDate } from '../shared/functions/dates';
import { makePdf, toDataUrl } from '../shared/functions/documents';

/** A document as stored: the record plus the file. The API never lists the file. */
export type StoredDocument = DocumentRecord & { content: string };

export type DocumentData = { documents: StoredDocument[] };

const HR = 'Alex Morgan';

/**
 * Three company policies (two to acknowledge, partly done), contracts for
 * everyone, Charlotte's first payslips, and a passport scan that lapses soon.
 */
export function createDocumentData(employees: Employee[], today = new Date()): DocumentData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const documents: StoredDocument[] = [];
    const add = (doc: Omit<StoredDocument, 'id' | 'content' | 'size' | 'mimeType'>, lines: string[]) => {
        const pdf = makePdf(doc.title, lines);
        documents.push({ id: documents.length + 1, ...doc, mimeType: 'application/pdf', size: pdf.length, content: toDataUrl(pdf, 'application/pdf') });
    };
    const name = (e: Employee) => `${e.firstName} ${e.lastName}`;
    const acked = (ids: number[], daysAgo: number) =>
        ids.filter(id => employees.some(e => e.id === id)).map((employeeId, i) => ({ employeeId, at: iso(-daysAgo + (i % 5)) }));

    add({
        title: 'Employee handbook 2026', fileName: 'employee-handbook-2026.pdf', category: 'Policy',
        uploadedAt: iso(-60), uploadedBy: HR, requiresAcknowledgement: true,
        acknowledgements: acked([1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 16, 17], 55),
    }, ['How we work at ACME: hours, time off, expenses and conduct.', 'Read it, then acknowledge it in ACME People.']);
    add({
        title: 'Code of conduct', fileName: 'code-of-conduct.pdf', category: 'Policy',
        uploadedAt: iso(-20), uploadedBy: HR, requiresAcknowledgement: true,
        acknowledgements: acked([1, 3, 7, 8, 11], 15),
    }, ['Treat people with respect. Speak up. Protect what we are trusted with.']);
    add({ title: 'Expenses policy', fileName: 'expenses-policy.pdf', category: 'Policy', uploadedAt: iso(-200), uploadedBy: HR },
        ['Claim within 30 days, with a receipt. Travel is economy class.']);

    for (const person of employees) {
        if (!person.startDate) continue;
        add({
            employeeId: person.id, title: `Employment contract - ${name(person)}`, fileName: `contract-${person.id}.pdf`,
            category: 'Contract', uploadedAt: person.startDate, uploadedBy: HR,
        }, [`Employment contract for ${name(person)}`, `Role: ${person.jobTitle ?? person.position}`, `Start date: ${person.startDate}`]);
    }
    const charlotte = employees.find(e => e.id === 15);
    if (charlotte) {
        for (const monthsAgo of [1, 0]) {
            const d = new Date(today.getFullYear(), today.getMonth() - monthsAgo, 25);
            const month = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
            add({
                employeeId: 15, title: `Payslip - ${month}`, fileName: `payslip-${toIsoDate(d).slice(0, 7)}.pdf`,
                category: 'Payslip', uploadedAt: toIsoDate(d) <= iso(0) ? toIsoDate(d) : iso(0), uploadedBy: HR,
            }, [`Payslip for ${name(charlotte)}`, `Period: ${month}`]);
        }
        add({
            employeeId: 15, title: 'Passport', fileName: 'passport.pdf', category: 'Identity',
            uploadedAt: iso(-42), uploadedBy: name(charlotte), uploadedById: 15, expiresAt: iso(24),
        }, ['Passport scan (demo)']);
    }
    return { documents };
}
