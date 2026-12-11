import { HttpInterceptorFn } from '@angular/common/http';
import { EnvironmentInjector, inject } from '@angular/core';
import { from, switchMap } from 'rxjs';

let backend: Promise<typeof import('./demo-backend').DemoBackend> | undefined;

/** The demo API's code and seed data, fetched once on first use. */
export const loadDemoBackend = () => (backend ??= import('./demo-backend').then((m) => m.DemoBackend));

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
