import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { AuditPage, AuditQuery } from '../infrastructure/types/audit';

/** The audit log, newest first. Read-only, and only for people with ViewAuditLog. */
@Injectable({ providedIn: 'root' })
export class AuditService {
  private readonly http = inject(HttpClient);

  getEntries(query: AuditQuery = {}) {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<AuditPage>('/audit-log', { params });
  }
}
