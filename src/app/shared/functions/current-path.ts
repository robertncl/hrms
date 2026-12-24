import { Signal, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

/** The path on screen, without its query or fragment, kept up to date as people move around. */
export function currentPath(): Signal<string> {
  const router = inject(Router);
  const strip = (url: string) => url.split(/[?#]/)[0];
  return toSignal(
    router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => strip(event.urlAfterRedirects)),
    ),
    { initialValue: strip(router.url) },
  );
}

/** Whether `path` is `prefix` or a page under it. */
export function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}
