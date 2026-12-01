import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { JourneyService } from './journey.service';

describe('JourneyService', () => {
  let service: JourneyService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(JourneyService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should read journeys and tasks', () => {
    service.getJourneys().subscribe();
    service.getJourneys(2).subscribe();
    service.getJourney(5).subscribe();
    service.getTasks().subscribe();
    service.getTasks({ journeyId: 5 }).subscribe();
    service.getTasks({ employeeId: 2 }).subscribe();
    for (const url of ['/journeys', '/journeys?employeeId=2', '/journeys/5', '/journey-tasks', '/journey-tasks?journeyId=5', '/journey-tasks?employeeId=2']) {
      http.expectOne({ method: 'GET', url }).flush([]);
    }
  });

  it('should start, cancel, tick and add', () => {
    service.startJourney({ employeeId: 2, kind: 'Offboarding', date: '2027-01-31' }).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/journeys' }).request.body).toEqual({ employeeId: 2, kind: 'Offboarding', date: '2027-01-31' });
    service.cancelJourney(5).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/journeys/5' }).request.body).toEqual({ status: 'Cancelled' });
    service.setDone(9, false).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/journey-tasks/9' }).request.body).toEqual({ done: false });
    service.addTask({ journeyId: 5, title: 'x', owner: 'HR', dueDate: '2027-01-01' }).subscribe();
    http.expectOne({ method: 'POST', url: '/journey-tasks' }).flush({});
  });
});
