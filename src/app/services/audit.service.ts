import { HttpClient } from '@angular/common/http';
import { queryParams } from '../shared/functions/query-params';
import { Injectable, inject } from '@angular/core';
import { AuditPage, AuditQuery } from '../infrastructure/types/audit';

/** The audit log, newest first. Read-only, and only for people with ViewAuditLog. */
@Injectable({ providedIn: 'root' })
export class AuditService {
  private readonly http = inject(HttpClient);

  getEntries(query: AuditQuery = {}) {
    return this.http.get<AuditPage>('/audit-log', { params: queryParams(query) });
  }
}
