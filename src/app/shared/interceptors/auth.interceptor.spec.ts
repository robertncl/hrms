import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from 'src/app/services/auth.service';
import { environment } from 'src/environments/environment';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let httpClient: HttpClient;
  let httpMock: HttpTestingController;
  let mockAuthService: { getToken: jasmine.Spy; endExpiredSession: jasmine.Spy };
  let navigate: jasmine.Spy;

  beforeEach(() => {
    mockAuthService = {
      getToken: jasmine.createSpy('getToken').and.returnValue(null),
      endExpiredSession: jasmine.createSpy('endExpiredSession').and.returnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: mockAuthService },
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should attach an Authorization header when a token is present and the URL targets our API', () => {
    mockAuthService.getToken.and.returnValue('abc123');

    httpClient.get(`${environment.apiUrl}/employees`).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/employees`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc123');
    req.flush({});
  });

  it('should not attach an Authorization header when there is no token', () => {
    mockAuthService.getToken.and.returnValue(null);

    httpClient.get(`${environment.apiUrl}/employees`).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/employees`);
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('should not attach an Authorization header for requests not bound for our API', () => {
    mockAuthService.getToken.and.returnValue('abc123');

    httpClient.get('https://external.example.com/data').subscribe();

    const req = httpMock.expectOne('https://external.example.com/data');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  describe('when the API answers 401', () => {
    const answer = (path: string, status: number) => {
      const failed = jasmine.createSpy('failed');
      httpClient.get(`${environment.apiUrl}${path}`).subscribe({ error: failed });
      httpMock.expectOne(`${environment.apiUrl}${path}`).flush({}, { status, statusText: 'No' });
      expect(failed).toHaveBeenCalled();
    };

    it('should end the session and go to sign-in, still failing the request', () => {
      mockAuthService.getToken.and.returnValue('abc123');
      answer('/employees', 401);
      expect(mockAuthService.endExpiredSession).toHaveBeenCalledOnceWith('abc123');
      expect(navigate).toHaveBeenCalledOnceWith(['/login'], { queryParams: { ended: 1 } });
    });

    it('should stay put when another request already ended it', () => {
      mockAuthService.getToken.and.returnValue('abc123');
      mockAuthService.endExpiredSession.and.returnValue(false);
      answer('/employees', 401);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('should leave other refusals, and the sign-in routes, alone', () => {
      mockAuthService.getToken.and.returnValue('abc123');
      answer('/employees', 403);
      answer('/api/auth/session', 401);
      expect(mockAuthService.endExpiredSession).not.toHaveBeenCalled();
    });
  });

  it('should not attach the token to a host that merely starts with the API URL', () => {
    mockAuthService.getToken.and.returnValue('secret-token');

    httpClient.get(`${environment.apiUrl}.evil.example/steal`).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}.evil.example/steal`);
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });
});
