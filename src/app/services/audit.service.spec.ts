import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  it('should ask for entries, leaving out empty filters', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuditService).getEntries({ q: 'liam', entity: '', employeeId: 2, limit: 50, offset: 0 }).subscribe();
    const req = http.expectOne((r) => r.url === '/audit-log');
    expect(req.request.params.keys().sort()).toEqual(['employeeId', 'limit', 'offset', 'q']);
    expect(req.request.params.get('employeeId')).toBe('2');
    req.flush({ total: 0, entries: [] });
    http.verify();
  });
});
