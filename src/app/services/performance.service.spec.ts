import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PerformanceService } from './performance.service';

describe('PerformanceService', () => {
  let service: PerformanceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PerformanceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should read goals, cycles and reviews', () => {
    service.getGoals().subscribe();
    service.getGoals(2).subscribe();
    service.getCycles().subscribe();
    service.getReviews().subscribe();
    service.getReviews({ cycleId: 2, employeeId: 3 }).subscribe();
    service.getReview(7).subscribe();
    for (const url of ['/goals', '/goals?employeeId=2', '/review-cycles', '/reviews', '/reviews?cycleId=2&employeeId=3', '/reviews/7']) {
      http.expectOne({ method: 'GET', url }).flush([]);
    }
  });

  it('should change a review one step at a time', () => {
    const part = { rating: 4 as const, highlights: 'a', growth: 'b' };
    service.saveSelf(7, part).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/reviews/7' }).request.body).toEqual({ self: part, submit: false });
    service.saveManager(7, part, true).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/reviews/7' }).request.body).toEqual({ manager: part, submit: true });
    service.acknowledge(7).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/reviews/7' }).request.body).toEqual({ acknowledge: true });
  });

  it('should write goals and cycles', () => {
    const goal = { employeeId: 2, title: 'x', dueDate: '2027-01-01', progress: 0, status: 'On track' as const };
    service.addGoal(goal).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/goals' }).request.body).toEqual(goal);
    service.updateGoal(3, { progress: 50 }).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/goals/3' }).request.body).toEqual({ progress: 50 });
    service.deleteGoal(3).subscribe();
    http.expectOne({ method: 'DELETE', url: '/goals/3' }).flush({});
    service.closeCycle(2).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/review-cycles/2' }).request.body).toEqual({ status: 'Closed' });
    service.startCycle({ name: 'Q1', periodStart: 'a', periodEnd: 'b', selfReviewDue: 'c', managerReviewDue: 'd' }).subscribe();
    http.expectOne({ method: 'POST', url: '/review-cycles' }).flush({});
  });
});
