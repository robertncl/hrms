import { DemoDatabase, StoredEnrollment } from './demo-data';
import { StoredDocument } from './demo-documents';
import { StoredSurvey } from './demo-surveys';
import { BenefitElection, BenefitPlan, EnrollmentWindow, SpecialEnrollment } from '../infrastructure/types/benefits';
import { PayBand, SalaryChange, SharePrice, StockGrant } from '../infrastructure/types/compensation';
import { Course } from '../infrastructure/types/course';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { Goal, ReviewCycle } from '../infrastructure/types/performance';
import { Project } from '../infrastructure/types/project';
import { TimeOffRequest } from '../infrastructure/types/time-off-request.type';
import { EMPLOYEE_FIELDS } from '../shared/functions/employees';

/** Every field of `T`, each named once: leaving one out, or adding one it doesn't have, won't compile. */
const fieldsOf = <T>(fields: Record<keyof T, true>): readonly string[] => Object.keys(fields);

/**
 * What a record of each kind holds. A create or an update may send anything;
 * only these are kept, so nobody can plant a field on a record for another
 * screen, or a later version, to trust.
 *
 * Reviews, candidates, jobs, offers and contracts aren't here: their own
 * routes pick out the fields they take.
 */
export const STORED_FIELDS: Partial<Record<keyof DemoDatabase, readonly string[]>> = {
  employees: EMPLOYEE_FIELDS,
  projects: fieldsOf<Project>({ id: true, name: true, description: true, image: true, employees: true, subProjectIds: true }),
  'time-off-requests': fieldsOf<TimeOffRequest>({
    id: true, employeeId: true, startDate: true, endDate: true, type: true, status: true, comment: true,
  }),
  // How many are enrolled is worked out for each reader, never stored.
  courses: fieldsOf<Omit<Course, 'enrolledCount' | 'completedCount'>>({
    id: true, title: true, category: true, format: true, durationHours: true, description: true, mandatory: true, modules: true,
  }),
  enrollments: fieldsOf<StoredEnrollment>({
    id: true, courseId: true, employeeId: true, assignedAt: true, dueDate: true, completedModules: true, completedAt: true,
  }),
  'pay-bands': fieldsOf<PayBand>({ id: true, position: true, level: true, currency: true, min: true, max: true }),
  'salary-changes': fieldsOf<SalaryChange>({
    id: true, employeeId: true, effectiveDate: true, baseSalary: true, currency: true, reason: true, status: true, note: true,
    proposedBy: true, proposedAt: true, decidedBy: true, decidedAt: true,
  }),
  'stock-grants': fieldsOf<StockGrant>({
    id: true, employeeId: true, kind: true, grantDate: true, shares: true, strikePrice: true, vestingStart: true,
    vestingMonths: true, cliffMonths: true, expirationDate: true, exercisedShares: true, note: true,
  }),
  'share-prices': fieldsOf<SharePrice>({ id: true, effectiveDate: true, pricePerShare: true, note: true }),
  goals: fieldsOf<Goal>({
    id: true, employeeId: true, title: true, description: true, dueDate: true, progress: true, status: true,
    updatedBy: true, updatedAt: true,
  }),
  'review-cycles': fieldsOf<ReviewCycle>({
    id: true, name: true, periodStart: true, periodEnd: true, selfReviewDue: true, managerReviewDue: true, status: true, startedAt: true,
  }),
  journeys: fieldsOf<Journey>({ id: true, employeeId: true, kind: true, date: true, status: true, startedBy: true, startedAt: true }),
  'journey-tasks': fieldsOf<JourneyTask>({
    id: true, journeyId: true, employeeId: true, title: true, owner: true, dueDate: true, doneAt: true, doneBy: true,
  }),
  documents: fieldsOf<StoredDocument>({
    id: true, employeeId: true, title: true, fileName: true, category: true, mimeType: true, size: true, uploadedAt: true,
    uploadedBy: true, uploadedById: true, expiresAt: true, requiresAcknowledgement: true, acknowledgements: true, content: true,
  }),
  surveys: fieldsOf<StoredSurvey>({
    id: true, title: true, description: true, questions: true, audience: true, status: true, closesAt: true,
    createdBy: true, openedAt: true, closedAt: true, respondents: true,
  }),
  'benefit-plans': fieldsOf<BenefitPlan>({
    id: true, category: true, name: true, summary: true, provider: true, monthly: true, pension: true,
  }),
  'enrollment-windows': fieldsOf<EnrollmentWindow>({ id: true, name: true, opensAt: true, closesAt: true, effectiveFrom: true }),
  'special-enrollments': fieldsOf<SpecialEnrollment>({
    id: true, employeeId: true, reason: true, until: true, grantedBy: true, grantedAt: true,
  }),
  'benefit-elections': fieldsOf<BenefitElection>({
    id: true, employeeId: true, category: true, planId: true, coverage: true, dependants: true, pensionPercent: true,
    effectiveFrom: true, submittedAt: true, reason: true,
  }),
};

/** Drops whatever a record of this kind doesn't hold. */
export function keepStoredFields(collection: keyof DemoDatabase, row: Record<string, unknown>): void {
  const known = STORED_FIELDS[collection];
  if (!known) return;
  for (const key of Object.keys(row)) {
    if (!known.includes(key)) delete row[key];
  }
}
