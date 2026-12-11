import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { lazyDemoBackendInterceptor, loadDemoBackend } from './demo-interceptor';
import { DEMO_PASSWORD } from './demo-accounts';

describe('lazyDemoBackendInterceptor', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([lazyDemoBackendInterceptor]))],
    });
  });

  afterEach(() => localStorage.clear());

  it('should load the demo API on first use and answer from it', async () => {
    (TestBed.inject(await loadDemoBackend())).latency = 0;
    const session = await firstValueFrom(
      TestBed.inject(HttpClient).post<{ user: { name: string } }>('/api/auth/login', { email: 'admin@acme.com', password: DEMO_PASSWORD }),
    );
    expect(session.user.name).toBe('Alex Morgan');
  });

  it('should load the demo API only once', async () => {
    expect(await loadDemoBackend()).toBe(await loadDemoBackend());
  });
});
