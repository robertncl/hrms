import { HttpParams } from '@angular/common/http';

/** A query string from the values given, leaving out empty ones. Values are encoded, so none can add a parameter of its own. */
export function queryParams(query: Record<string, string | number | boolean | null | undefined>): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
  }
  return params;
}
