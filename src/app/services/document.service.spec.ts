import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DocumentService } from './document.service';

describe('DocumentService', () => {
  let service: DocumentService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(DocumentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should list, upload, acknowledge and remove', () => {
    service.getDocuments().subscribe();
    http.expectOne({ method: 'GET', url: '/documents' }).flush([]);
    service.getDocuments(15).subscribe();
    http.expectOne({ method: 'GET', url: '/documents?employeeId=15' }).flush([]);
    service.acknowledge(3).subscribe();
    expect(http.expectOne({ method: 'PATCH', url: '/documents/3' }).request.body).toEqual({ acknowledge: true });
    service.remove(3).subscribe();
    http.expectOne({ method: 'DELETE', url: '/documents/3' }).flush({});
    service.upload({ title: 't', fileName: 'a.txt', category: 'Other', mimeType: 'text/plain', size: 2, content: 'data:text/plain;base64,aGk=' }).subscribe();
    http.expectOne({ method: 'POST', url: '/documents' }).flush({});
  });

  it('should turn a fetched file into a Blob of an accepted type only', async () => {
    let result: { blob: Blob; fileName: string } | undefined;
    service.getFile(3).subscribe((r) => (result = r));
    http.expectOne('/documents/3/content').flush({ content: 'data:text/plain;base64,aGk=', fileName: '../x.txt', mimeType: 'text/plain' });
    expect(result!.fileName).toBe('x.txt');
    expect(result!.blob.type).toBe('text/plain');
    expect(await result!.blob.text()).toBe('hi');

    service.getFile(4).subscribe((r) => (result = r));
    http.expectOne('/documents/4/content').flush({ content: 'data:text/html;base64,PHNjcmlwdD4=', fileName: 'x.html', mimeType: 'text/html' });
    expect(result!.blob.type).toBe('application/octet-stream');
    expect(result!.blob.size).toBe(0);
  });
});
