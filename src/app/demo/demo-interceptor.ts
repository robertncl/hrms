import { HttpInterceptorFn } from '@angular/common/http';
import { EnvironmentInjector, inject } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { loadOnce } from '../shared/functions/load-once';
import { shouldSaveData, whenIdle } from '../shared/functions/when-idle';

/** The demo API's code and seed data, fetched once on first use, and again if that fails. */
export const loadDemoBackend = loadOnce(() => import('./demo-backend').then((m) => m.DemoBackend));

/**
 * Fetches the demo API while someone is still typing their password, so
 * signing in doesn't wait for it. If that fails, the sign-in request tries
 * again and is the one to report it.
 */
export function preloadDemoBackend(): void {
  if (!environment.demo || shouldSaveData()) return;
  whenIdle().then(loadDemoBackend).catch(() => undefined);
}

/**
 * Serves API requests from the in-browser demo backend, loaded on the first
 * request. Importing it lazily keeps the mock API and its seed data out of
 * the initial bundle, and out of every download when `environment.demo` is off.
 */
export const lazyDemoBackendInterceptor: HttpInterceptorFn = (req, next) => {
  const injector = inject(EnvironmentInjector);
  return from(loadDemoBackend()).pipe(
    switchMap((DemoBackend) => injector.get(DemoBackend).handle(req) ?? next(req)),
  );
};
