import { signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, EMPTY, Observable } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

/**
 * A request's result as signals. On its own `toSignal` throws a failed
 * request's error every time it is read, which stops the page rendering. Here
 * a failure is only state: the page says so and offers `retry()`, and whatever
 * had loaded before stays. Call it where `toSignal` can be called.
 */
export function loadable<T>(load: () => Observable<T>) {
  const failed = signal(false);
  const attempts = new BehaviorSubject<void>(undefined);
  const value = toSignal(
    attempts.pipe(
      switchMap(() =>
        load().pipe(
          catchError(() => {
            failed.set(true);
            return EMPTY;
          }),
        ),
      ),
    ),
  );
  return {
    /** Undefined until the first load that works. */
    value,
    failed: failed.asReadonly(),
    retry: () => {
      failed.set(false);
      attempts.next();
    },
  };
}
