import { HttpInterceptorFn } from '@angular/common/http';
import { EnvironmentInjector, inject } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { loadOnce } from '../shared/functions/load-once';

/** The demo API's code and seed data, fetched once on first use, and again if that fails. */
export const loadDemoBackend = loadOnce(() => import('./demo-backend').then((m) => m.DemoBackend));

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
