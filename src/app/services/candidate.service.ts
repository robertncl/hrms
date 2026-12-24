import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Candidate } from '../infrastructure/types/candidate';

export type NewCandidate = Pick<Candidate, 'firstName' | 'lastName' | 'email' | 'phone' | 'position' | 'level' | 'source'> & { jobId: number };

@Injectable({
  providedIn: 'root',
})
export class CandidateService {
  private readonly http = inject(HttpClient);

  getCandidates() {
    return this.http.get<Candidate[]>('/candidates');
  }

  getCandidatesByName(name: string) {
    // Encoded, so a name holding & or = can't add filters of its own.
    return this.http.get<Candidate[]>('/candidates', { params: { firstName_like: name } });
  }

  getCandidate(id: number) {
    return this.http.get<Candidate>(`/candidates/${id}`);
  }

  addCandidate(candidate: NewCandidate) {
    return this.http.post<Candidate>('/candidates', candidate);
  }

  /** Adds them to People on the terms of the offer they accepted. */
  hire(id: number) {
    return this.http.post<Candidate>(`/candidates/${id}/hire`, {});
  }

  /** Ticks or unticks pre-start checks, by name. */
  setChecks(id: number, checks: Record<string, boolean>) {
    return this.http.patch<Candidate>(`/candidates/${id}`, { checks });
  }

  updateCandidate(id: number, changes: Partial<Candidate>) {
    return this.http.patch<Candidate>(`/candidates/${id}`, changes);
  }
}