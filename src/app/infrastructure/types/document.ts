export const DOCUMENT_CATEGORIES = ['Contract', 'Payslip', 'Identity', 'Certificate', 'Policy', 'Other'] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/** What people may file for themselves. Contracts and payslips come from HR; policies are company-wide. */
export const SELF_SERVICE_CATEGORIES: DocumentCategory[] = ['Identity', 'Certificate', 'Other'];

/** The only kinds of file accepted, by type, with the extensions each may carry. Nothing that a browser would run. */
export const DOCUMENT_TYPES: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'text/plain': ['txt'],
};

/** Per file, and for all files together: the demo keeps them in the browser's storage. */
export const MAX_DOCUMENT_BYTES = 512 * 1024;
export const MAX_TOTAL_DOCUMENT_BYTES = 3 * 1024 * 1024;

export type Acknowledgement = { employeeId: number; at: string };

/**
 * A file on record. One with no `employeeId` is company-wide (a policy) and
 * everyone sees it; anything else is for the person and HR only.
 */
export type DocumentRecord = {
  id: number;
  employeeId?: number;
  title: string;
  fileName: string;
  category: DocumentCategory;
  mimeType: string;
  /** Bytes. */
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  /** Who uploaded it, when it was a person rather than HR: they may remove it again. */
  uploadedById?: number;
  /** Identity documents and certificates lapse. */
  expiresAt?: string;
  /** Company policies everyone has to confirm they've read. */
  requiresAcknowledgement?: boolean;
  acknowledgements?: Acknowledgement[];
};

/** What an upload sends: the record's fields and the file as a data URL. */
export type DocumentUpload = Pick<DocumentRecord, 'title' | 'fileName' | 'category' | 'mimeType' | 'size'>
  & Partial<Pick<DocumentRecord, 'employeeId' | 'expiresAt' | 'requiresAcknowledgement'>>
  & { content: string };
