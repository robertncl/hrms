import { EnvironmentProviders, Provider, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Survey, SurveyResults } from 'src/app/infrastructure/types/survey';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { SurveyService } from 'src/app/services/survey.service';

const questions = [
  { id: 'q1', kind: 'scale' as const, text: 'I know what is expected of me.' },
  { id: 'enps', kind: 'enps' as const, text: 'Recommend ACME?' },
  { id: 'comment', kind: 'text' as const, text: 'Anything else?' },
];

export function surveyFixtures(): Survey[] {
  return [
    { id: 1, title: 'Q3 pulse', questions, audience: 'Everyone', status: 'Closed', closesAt: '2026-10-01', closedAt: '2026-10-01', createdBy: 'Alex Morgan', responded: true, responseCount: 14, eligible: 18 },
    { id: 2, title: 'Q4 pulse', description: 'Five minutes.', questions, audience: 'Everyone', status: 'Open', closesAt: '2099-12-10', createdBy: 'Alex Morgan', responded: false, responseCount: 9, eligible: 18 },
    { id: 3, title: 'Office days', questions: [questions[0]], audience: 'Engineering', status: 'Draft', closesAt: '2099-12-30', createdBy: 'Alex Morgan', responseCount: 0, eligible: 10 },
  ];
}

export const resultsFixture: SurveyResults = {
  surveyId: 1, responses: 14, eligible: 18, hidden: false, hiddenGroups: 1,
  questions: [
    { id: 'q1', kind: 'scale', text: 'I know what is expected of me.', answered: 14, average: 3.9, favourable: 71, distribution: [0, 1, 3, 6, 4] },
    { id: 'enps', kind: 'enps', text: 'Recommend ACME?', answered: 14, enps: { score: 21, promoters: 43, passives: 35, detractors: 22 } },
    { id: 'comment', kind: 'text', text: 'Anything else?', answered: 2 },
  ],
  byDepartment: [{ department: 'Engineering', responses: 7, enps: 14, favourable: 71 }],
  comments: ['Fewer meetings'],
};

export function createSurveyMocks() {
  const surveys = surveyFixtures();
  return {
    surveys,
    service: {
      getSurveys: jasmine.createSpy('getSurveys').and.returnValue(of(surveys)),
      getSurvey: jasmine.createSpy('getSurvey').and.callFake((id: number) => of(surveys.find((s) => s.id === id))),
      getResults: jasmine.createSpy('getResults').and.returnValue(of(resultsFixture)),
      respond: jasmine.createSpy('respond').and.returnValue(of({ responded: true })),
      create: jasmine.createSpy('create').and.returnValue(of({ id: 9 })),
      update: jasmine.createSpy('update').and.returnValue(of({})),
      remove: jasmine.createSpy('remove').and.returnValue(of({})),
    },
    currentUser: signal<User | null>(null),
  };
}

export type SurveyMocks = ReturnType<typeof createSurveyMocks>;

export function provideSurveyTesting(mocks: SurveyMocks): (Provider | EnvironmentProviders)[] {
  return [provideRouter([]), { provide: SurveyService, useValue: mocks.service }, { provide: AuthService, useValue: { currentUser: mocks.currentUser } }];
}
