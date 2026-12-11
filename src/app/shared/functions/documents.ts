import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_TYPES,
  DocumentCategory,
  DocumentRecord,
  MAX_DOCUMENT_BYTES,
} from 'src/app/infrastructure/types/document';
import { isIsoDate } from './dates';

/** A file name safe to store and to offer back as a download name: no folders, no control characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim();
  return cleaned.slice(-120) || 'document';
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/** The bytes of a `data:<type>;base64,…` URL, or null if it isn't one of the given type. */
export function decodeDataUrl(content: unknown, mimeType: string): Uint8Array | null {
  if (typeof content !== 'string') return null;
  const prefix = `data:${mimeType};base64,`;
  if (!content.startsWith(prefix)) return null;
  try {
    const binary = atob(content.slice(prefix.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** What each accepted type is called in messages. */
const TYPE_NAMES: Record<string, string> = {
  'application/pdf': 'a PDF',
  'image/png': 'a PNG image',
  'image/jpeg': 'a JPEG image',
  'text/plain': 'plain text',
};

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((b, i) => bytes[i] === b);

/** Whether the bytes really are the type claimed, so a renamed file can't pass as another. */
export function matchesType(bytes: Uint8Array, mimeType: string): boolean {
  switch (mimeType) {
    case 'application/pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case 'image/png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'text/plain':
      // Text has no signature; refuse anything binary, or anything that is really markup.
      if (bytes.includes(0)) return false;
      return !/^\s*<(?:!doctype|html|svg|script)/i.test(new TextDecoder().decode(bytes.slice(0, 256)));
    default:
      return false;
  }
}

/** "48 KB", "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Why an upload can't be stored, or null when it can. Checks the file itself, not only what it claims. */
export function documentProblem(doc: Partial<Record<keyof DocumentRecord | 'content', unknown>>): string | null {
  if (typeof doc.title !== 'string' || !doc.title.trim() || doc.title.length > 120) return 'Give the document a title (up to 120 characters).';
  if (!DOCUMENT_CATEGORIES.includes(doc.category as DocumentCategory)) return 'Choose a category.';
  const mimeType = doc.mimeType as string;
  const allowed = DOCUMENT_TYPES[mimeType];
  if (!allowed) return 'Upload a PDF, PNG, JPEG or plain-text file.';
  if (typeof doc.fileName !== 'string' || !allowed.includes(extensionOf(doc.fileName))) {
    return `${TYPE_NAMES[mimeType].replace(/^a /, 'A ').replace(/^plain/, 'Plain')} file should end in .${allowed.join(' or .')}.`;
  }
  // Refuse an oversized file from its length alone, before decoding it: base64
  // spends 4 characters on every 3 bytes, plus the data: prefix.
  const maxLength = `data:${mimeType};base64,`.length + Math.ceil(MAX_DOCUMENT_BYTES / 3) * 4;
  if (typeof doc.content === 'string' && doc.content.length > maxLength) return `Files can be up to ${formatBytes(MAX_DOCUMENT_BYTES)} in this demo.`;
  const bytes = decodeDataUrl(doc.content, mimeType);
  if (!bytes) return "That file couldn't be read.";
  if (bytes.length > MAX_DOCUMENT_BYTES) return `Files can be up to ${formatBytes(MAX_DOCUMENT_BYTES)} in this demo.`;
  if (bytes.length === 0) return 'That file is empty.';
  if (doc.size !== bytes.length) return "That file's size doesn't match what was sent.";
  if (!matchesType(bytes, mimeType)) return `That file isn't really ${TYPE_NAMES[mimeType]}.`;
  if (doc.expiresAt !== undefined && !isIsoDate(doc.expiresAt)) return 'Pick a real expiry date, or leave it empty.';
  if (doc.requiresAcknowledgement && doc.employeeId !== undefined) return 'Only company-wide documents ask everyone to acknowledge them.';
  const companyWide = doc.employeeId === undefined || doc.employeeId === null;
  if (companyWide !== (doc.category === 'Policy')) {
    return companyWide ? 'Company-wide documents are policies.' : "Policies are company-wide: don't file one for a single person.";
  }
  return null;
}

/** Days until a document lapses (negative once it has), or null if it doesn't. */
export function daysToExpiry(doc: Pick<DocumentRecord, 'expiresAt'>, today: string): number | null {
  if (!doc.expiresAt) return null;
  return Math.round((Date.parse(`${doc.expiresAt}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / 86_400_000);
}

export function hasAcknowledged(doc: Pick<DocumentRecord, 'acknowledgements'>, employeeId: number | undefined): boolean {
  return employeeId !== undefined && !!doc.acknowledgements?.some((a) => a.employeeId === employeeId);
}

/** A one-page PDF with a title and lines of text. ASCII only: accents are dropped. */
export function makePdf(title: string, lines: string[]): string {
  const ascii = (text: string) => text.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, (c) => `\\${c}`);
  const text = [`BT /F1 18 Tf 72 760 Td (${ascii(title)}) Tj ET`,
    ...lines.map((line, i) => `BT /F1 11 Tf 72 ${728 - i * 18} Td (${ascii(line)}) Tj ET`)].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export function toDataUrl(text: string, mimeType: string): string {
  return `data:${mimeType};base64,${btoa(text)}`;
}
