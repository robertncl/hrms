import { Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, Observable, from } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { shouldSaveData, whenIdle } from './functions/when-idle';

/**
 * Fetches the pages behind the main navigation (`data: { preload: true }`)
 * while the browser is idle, so they open without waiting for a download.
 * Everything else still loads when it is opened.
 */
@Injectable({ providedIn: 'root' })
export class IdlePreload implements PreloadingStrategy {
  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (!route.data?.['preload'] || shouldSaveData()) return EMPTY;
    // A failure costs nothing: opening the page tries again.
    return from(whenIdle()).pipe(switchMap(load), catchError(() => EMPTY));
  }
}
