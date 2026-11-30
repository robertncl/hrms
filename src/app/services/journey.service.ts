import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Journey, JourneyKind, JourneyTask } from '../infrastructure/types/journey';

/**
 * Onboarding and offboarding. The API returns only the journeys the signed-in
 * person may see: their own, the people below them, or everyone's for whoever
 * runs journeys.
 */
@Injectable({ providedIn: 'root' })
export class JourneyService {
  private readonly http = inject(HttpClient);

  getJourneys(employeeId?: number) {
    return this.http.get<Journey[]>(employeeId === undefined ? '/journeys' : `/journeys?employeeId=${employeeId}`);
  }

  getJourney(id: number) {
    return this.http.get<Journey>(`/journeys/${id}`);
  }

  /** Creates the journey and its checklist from the template. */
  startJourney(journey: { employeeId: number; kind: JourneyKind; date: string }) {
    return this.http.post<Journey>('/journeys', journey);
  }

  cancelJourney(id: number) {
    return this.http.patch<Journey>(`/journeys/${id}`, { status: 'Cancelled' });
  }

  getTasks(query: { journeyId?: number; employeeId?: number } = {}) {
    const params = Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join('&');
    return this.http.get<JourneyTask[]>(params ? `/journey-tasks?${params}` : '/journey-tasks');
  }

  setDone(id: number, done: boolean) {
    return this.http.patch<JourneyTask>(`/journey-tasks/${id}`, { done });
  }

  addTask(task: Pick<JourneyTask, 'journeyId' | 'title' | 'owner' | 'dueDate'>) {
    return this.http.post<JourneyTask>('/journey-tasks', task);
  }
}
