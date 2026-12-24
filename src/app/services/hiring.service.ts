import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Contract, Job, Offer, OfferAction, OfferTerms } from '../infrastructure/types/hiring';
import { queryParams } from '../shared/functions/query-params';

export type JobDraft = Omit<Job, 'id' | 'createdBy' | 'createdAt' | 'candidateCount' | 'hiredCount'>;

/** Jobs, offers and contracts. Candidates themselves are in CandidateService. */
@Injectable({ providedIn: 'root' })
export class HiringService {
  private readonly http = inject(HttpClient);

  getJobs() {
    return this.http.get<Job[]>('/jobs');
  }

  addJob(job: JobDraft) {
    return this.http.post<Job>('/jobs', job);
  }

  updateJob(id: number, changes: Partial<JobDraft>) {
    return this.http.patch<Job>(`/jobs/${id}`, changes);
  }

  /** Everything offered to one candidate, oldest first. */
  getOffers(candidateId: number) {
    return this.http.get<Offer[]>('/offers', { params: queryParams({ candidateId }) });
  }

  writeOffer(candidateId: number, terms: Partial<OfferTerms>) {
    return this.http.post<Offer>('/offers', { ...terms, candidateId });
  }

  editOffer(id: number, terms: Partial<OfferTerms>) {
    return this.http.patch<Offer>(`/offers/${id}`, terms);
  }

  moveOffer(id: number, action: OfferAction, reason?: string) {
    return this.http.patch<Offer>(`/offers/${id}`, { action, ...(reason ? { reason } : {}) });
  }

  /** The contracts the viewer may see; without the rate for people whose pay they may not. */
  getContracts(employeeId?: number) {
    return this.http.get<Contract[]>('/contracts', { params: queryParams({ employeeId }) });
  }

  extendContract(extension: Pick<Contract, 'employeeId' | 'endDate' | 'rate' | 'rateUnit'>) {
    return this.http.post<Contract>('/contracts', extension);
  }
}
