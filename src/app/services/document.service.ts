import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { DOCUMENT_TYPES, DocumentRecord, DocumentUpload } from '../infrastructure/types/document';
import { decodeDataUrl, safeFileName } from '../shared/functions/documents';

/**
 * Documents. Listings never include the files; a file is fetched on its own
 * when someone downloads it, and the API logs that for personal documents.
 */
@Injectable({ providedIn: 'root' })
export class DocumentService {
  private readonly http = inject(HttpClient);

  /** Everything the signed-in person may see: company policies, their own, and (for HR) everyone's. */
  getDocuments(employeeId?: number) {
    return this.http.get<DocumentRecord[]>(employeeId === undefined ? '/documents' : `/documents?employeeId=${employeeId}`);
  }

  upload(document: DocumentUpload) {
    return this.http.post<DocumentRecord>('/documents', document);
  }

  remove(id: number) {
    return this.http.delete(`/documents/${id}`);
  }

  acknowledge(id: number) {
    return this.http.patch<DocumentRecord>(`/documents/${id}`, { acknowledge: true });
  }

  /** The file as a Blob of its stored type, ready to save. */
  getFile(id: number) {
    return this.http.get<{ content: string; fileName: string; mimeType: string }>(`/documents/${id}/content`).pipe(
      map(({ content, fileName, mimeType }) => {
        // Only ever hand the browser one of the accepted types, so nothing it downloads can run.
        const allowed = !!DOCUMENT_TYPES[mimeType];
        const type = allowed ? mimeType : 'application/octet-stream';
        // A file of any other type isn't handed over at all.
        const bytes = (allowed ? decodeDataUrl(content, mimeType) : null) ?? new Uint8Array();
        return { blob: new Blob([bytes as BlobPart], { type }), fileName: safeFileName(fileName) };
      }),
    );
  }
}

/** Saves a Blob as a file. Always a download, never opened in the page. */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
