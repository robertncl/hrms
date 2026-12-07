import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { BenefitElection, BenefitPlan, EnrollmentWindow, SpecialEnrollment } from '../infrastructure/types/benefits';

export type ElectionDraft = Pick<BenefitElection, 'employeeId' | 'category'> & Partial<Pick<BenefitElection, 'planId' | 'coverage' | 'dependants' | 'pensionPercent' | 'effectiveFrom'>>;

/** Benefit plans, enrollment windows and choices. Choices come back only for the person and HR. */
@Injectable({ providedIn: 'root' })
export class BenefitsService {
  private readonly http = inject(HttpClient);

  getPlans() {
    return this.http.get<BenefitPlan[]>('/benefit-plans');
  }

  getWindows() {
    return this.http.get<EnrollmentWindow[]>('/enrollment-windows');
  }

  addWindow(window: Omit<EnrollmentWindow, 'id'>) {
    return this.http.post<EnrollmentWindow>('/enrollment-windows', window);
  }

  getElections(employeeId?: number) {
    return this.http.get<BenefitElection[]>(employeeId === undefined ? '/benefit-elections' : `/benefit-elections?employeeId=${employeeId}`);
  }

  /** A new choice for one category. Earlier ones stay as history. */
  choose(election: ElectionDraft) {
    return this.http.post<BenefitElection>('/benefit-elections', election);
  }

  getSpecialEnrollments(employeeId?: number) {
    return this.http.get<SpecialEnrollment[]>(employeeId === undefined ? '/special-enrollments' : `/special-enrollments?employeeId=${employeeId}`);
  }

  grantSpecialEnrollment(special: Pick<SpecialEnrollment, 'employeeId' | 'reason' | 'until'>) {
    return this.http.post<SpecialEnrollment>('/special-enrollments', special);
  }
}
