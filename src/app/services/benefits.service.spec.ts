import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BenefitsService } from './benefits.service';

describe('BenefitsService', () => {
  it('should talk to the benefits routes', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(BenefitsService);
    const http = TestBed.inject(HttpTestingController);
    service.getPlans().subscribe();
    service.getWindows().subscribe();
    service.getElections().subscribe();
    service.getElections(15).subscribe();
    service.getSpecialEnrollments(15).subscribe();
    for (const url of ['/benefit-plans', '/enrollment-windows', '/benefit-elections', '/benefit-elections?employeeId=15', '/special-enrollments?employeeId=15']) {
      http.expectOne({ method: 'GET', url }).flush([]);
    }
    service.choose({ employeeId: 15, category: 'Dental', planId: 3, coverage: 'Just me' }).subscribe();
    expect(http.expectOne({ method: 'POST', url: '/benefit-elections' }).request.body).toEqual({ employeeId: 15, category: 'Dental', planId: 3, coverage: 'Just me' });
    service.grantSpecialEnrollment({ employeeId: 15, reason: 'Separation', until: '2027-01-31' }).subscribe();
    http.expectOne({ method: 'POST', url: '/special-enrollments' }).flush({});
    service.addWindow({ name: 'x', opensAt: 'a', closesAt: 'b', effectiveFrom: 'c' }).subscribe();
    http.expectOne({ method: 'POST', url: '/enrollment-windows' }).flush({});
    http.verify();
  });
});
