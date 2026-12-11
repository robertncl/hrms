import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Candidate } from '../infrastructure/types/candidate';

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

  updateCandidate(id: number, changes: Partial<Candidate>) {
    return this.http.patch<Candidate>(`/candidates/${id}`, changes);
  }
}