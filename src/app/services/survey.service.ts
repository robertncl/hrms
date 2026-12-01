import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Survey, SurveyAnswers, SurveyResults } from '../infrastructure/types/survey';

export type SurveyDraft = Pick<Survey, 'title' | 'questions' | 'audience' | 'closesAt'> & { description?: string };

/** Surveys, anonymous answers, and results that only ever hold totals. */
@Injectable({ providedIn: 'root' })
export class SurveyService {
  private readonly http = inject(HttpClient);

  getSurveys() {
    return this.http.get<Survey[]>('/surveys');
  }

  getSurvey(id: number) {
    return this.http.get<Survey>(`/surveys/${id}`);
  }

  create(survey: SurveyDraft) {
    return this.http.post<Survey>('/surveys', survey);
  }

  update(id: number, changes: Partial<SurveyDraft & Pick<Survey, 'status'>>) {
    return this.http.patch<Survey>(`/surveys/${id}`, changes);
  }

  remove(id: number) {
    return this.http.delete(`/surveys/${id}`);
  }

  respond(id: number, answers: SurveyAnswers) {
    return this.http.post<{ responded: true }>(`/surveys/${id}/responses`, { answers });
  }

  getResults(id: number) {
    return this.http.get<SurveyResults>(`/surveys/${id}/results`);
  }
}
