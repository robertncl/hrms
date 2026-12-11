import { MAX_DOCUMENT_BYTES } from 'src/app/infrastructure/types/document';
import { daysToExpiry, decodeDataUrl, documentProblem, extensionOf, formatBytes, hasAcknowledged, makePdf, matchesType, safeFileName, toDataUrl } from './documents';

const bytes = (text: string) => new TextEncoder().encode(text);
const pdf = makePdf('Contract', ['Line one', 'Café (accents) and \\ backslash']);
const upload = (extra: Record<string, unknown> = {}) => ({
  employeeId: 2, title: 'Contract', fileName: 'contract.pdf', category: 'Contract', mimeType: 'application/pdf',
  size: pdf.length, content: toDataUrl(pdf, 'application/pdf'), ...extra,
});

describe('documents', () => {
  it('should strip folders and control characters from file names', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\Users\\me\\cv.pdf')).toBe('cv.pdf');
    expect(safeFileName('re\u0000port<1>.pdf')).toBe('report1.pdf');
    expect(safeFileName('...')).toBe('document');
    expect(safeFileName('x'.repeat(200) + '.pdf').length).toBe(120);
    expect(extensionOf('a.b.PDF')).toBe('pdf');
    expect(extensionOf('noext')).toBe('');
  });

  it('should recognise files by their first bytes, not their label', () => {
    expect(matchesType(bytes('%PDF-1.4 x'), 'application/pdf')).toBeTrue();
    expect(matchesType(bytes('<html>'), 'application/pdf')).toBeFalse();
    expect(matchesType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'image/png')).toBeTrue();
    expect(matchesType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg')).toBeTrue();
    expect(matchesType(bytes('hello'), 'text/plain')).toBeTrue();
    expect(matchesType(bytes('  <svg onload=x>'), 'text/plain')).toBeFalse();
    expect(matchesType(new Uint8Array([104, 0, 105]), 'text/plain')).toBeFalse();
    expect(matchesType(bytes('x'), 'text/html')).toBeFalse();
  });

  it('should decode only a data URL of the expected type', () => {
    expect(decodeDataUrl('data:text/plain;base64,aGk=', 'text/plain')).toEqual(bytes('hi'));
    expect(decodeDataUrl('data:text/html;base64,aGk=', 'text/plain')).toBeNull();
    expect(decodeDataUrl('data:text/plain;base64,***', 'text/plain')).toBeNull();
    expect(decodeDataUrl(42, 'text/plain')).toBeNull();
  });

  it('should write a real one-page PDF, ASCII only', () => {
    expect(pdf.startsWith('%PDF-1.4')).toBeTrue();
    expect(pdf.trim().endsWith('%%EOF')).toBeTrue();
    expect(pdf).toContain('(Cafe \\(accents\\) and \\\\ backslash)');
    // The cross-reference table points at each object.
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
  });

  describe('checking an upload', () => {
    it('should accept a real file of an allowed type', () => {
      expect(documentProblem(upload())).toBeNull();
    });

    it('should refuse a file too big without decoding it', () => {
      const decode = spyOn(window, 'atob').and.callThrough();
      const huge = `data:application/pdf;base64,${'A'.repeat(8 * 1024 * 1024)}`;
      expect(documentProblem(upload({ content: huge, size: 6 * 1024 * 1024 }))).toContain('Files can be up to');
      expect(decode).not.toHaveBeenCalled();
    });

    it('should accept a file of exactly the largest size', () => {
      const largest = '%PDF-' + 'x'.repeat(MAX_DOCUMENT_BYTES - 5);
      expect(documentProblem(upload({ content: toDataUrl(largest, 'application/pdf'), size: largest.length }))).toBeNull();
    });

    it('should refuse files that are not what they claim, or too big', () => {
      const html = '<html><script>alert(1)</script></html>';
      expect(documentProblem(upload({ content: toDataUrl(html, 'application/pdf'), size: html.length }))).toBe("That file isn't really a PDF.");
      expect(documentProblem(upload({ mimeType: 'text/html' }))).toBe('Upload a PDF, PNG, JPEG or plain-text file.');
      expect(documentProblem(upload({ mimeType: 'image/svg+xml' }))).toBe('Upload a PDF, PNG, JPEG or plain-text file.');
      expect(documentProblem(upload({ fileName: 'contract.exe' }))).toBe('A PDF file should end in .pdf.');
      expect(documentProblem(upload({ size: 1 }))).toBe("That file's size doesn't match what was sent.");
      expect(documentProblem(upload({ content: 'data:application/pdf;base64,' }))).toBe('That file is empty.');
      const big = 'x'.repeat(MAX_DOCUMENT_BYTES + 1);
      expect(documentProblem(upload({ mimeType: 'text/plain', fileName: 'a.txt', content: toDataUrl(big, 'text/plain'), size: big.length })))
        .toBe('Files can be up to 512 KB in this demo.');
    });

    it('should keep policies company-wide and everything else personal', () => {
      expect(documentProblem(upload({ category: 'Policy' }))).toBe("Policies are company-wide: don't file one for a single person.");
      expect(documentProblem(upload({ employeeId: undefined }))).toBe('Company-wide documents are policies.');
      expect(documentProblem(upload({ employeeId: undefined, category: 'Policy', requiresAcknowledgement: true }))).toBeNull();
      expect(documentProblem(upload({ requiresAcknowledgement: true }))).toBe('Only company-wide documents ask everyone to acknowledge them.');
    });

    it('should check the title, category and expiry', () => {
      expect(documentProblem(upload({ title: ' ' }))).toBe('Give the document a title (up to 120 characters).');
      expect(documentProblem(upload({ category: 'Secret' }))).toBe('Choose a category.');
      expect(documentProblem(upload({ expiresAt: 'soon' }))).toBe('Pick a real expiry date, or leave it empty.');
    });
  });

  it('should count days to expiry and know who acknowledged', () => {
    expect(daysToExpiry({ expiresAt: '2026-12-24' }, '2026-11-30')).toBe(24);
    expect(daysToExpiry({ expiresAt: '2026-11-01' }, '2026-11-30')).toBe(-29);
    expect(daysToExpiry({}, '2026-11-30')).toBeNull();
    expect(hasAcknowledged({ acknowledgements: [{ employeeId: 3, at: 'x' }] }, 3)).toBeTrue();
    expect(hasAcknowledged({ acknowledgements: [{ employeeId: 3, at: 'x' }] }, undefined)).toBeFalse();
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(48 * 1024)).toBe('48 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
