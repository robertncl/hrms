import { HttpErrorResponse } from '@angular/common/http';

/**
 * What to tell someone whose request failed: the API's own reason if it gave
 * one, `refused` if it answered without one, and otherwise that it was never
 * reached (offline, or a download that broke off).
 */
export function failureMessage(error: unknown, refused: string): string {
  if (error instanceof HttpErrorResponse && error.status) return error.error?.message ?? refused;
  return "We couldn't reach ACME People. Check your connection and try again.";
}
