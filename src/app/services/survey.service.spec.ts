import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SurveyService } from './survey.service';

describe('SurveyService', () => {
  it('should talk to the survey routes', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(SurveyService);
    const http = TestBed.inject(HttpTestingController);
    service.getSurveys().subscribe();
    http.expectOne({ method: 'GET', url: '/surveys' }).flush([]);
    service.getSurvey(2).subscribe();
    http.expectOne({ method: 'GET', url: '/surveys/2' }).flush({});
    service.getResults(2).subscribe();
    http.expectOne({ method: 'GET', url: '/surveys/2/results' }).flush({});
    service.respond(2, { q1: 4 }).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/surveys/2/responses' }).request.body).toEqual({ answers: { q1: 4 } });
    service.update(2, { status: 'Closed' }).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/surveys/2' }).request.body).toEqual({ status: 'Closed' });
    service.create({ title: 't', questions: [], audience: 'Everyone', closesAt: '2027-01-01' }).subscribe();
    http.expectOne({ method: 'POST', url: '/surveys' }).flush({});
    service.remove(3).subscribe();
    http.expectOne({ method: 'DELETE', url: '/surveys/3' }).flush({});
    http.verify();
  });
});
