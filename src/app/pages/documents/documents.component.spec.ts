import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { DocumentRecord } from 'src/app/infrastructure/types/document';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { DocumentService } from 'src/app/services/document.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { grantRole } from 'src/testing/roles';
import { makePdf, offsetDays } from 'src/testing/documents.helpers';
import { DocumentsComponent } from './documents.component';

describe('DocumentsComponent', () => {
  let fixture: ComponentFixture<DocumentsComponent>;
  let component: DocumentsComponent;
  const currentUser = signal<User | null>(null);
  let service: Record<string, jasmine.Spy>;

  const docs: DocumentRecord[] = [
    { id: 1, title: 'Code of conduct', fileName: 'c.pdf', category: 'Policy', mimeType: 'application/pdf', size: 700, uploadedAt: '2026-11-10', uploadedBy: 'Alex Morgan', requiresAcknowledgement: true, acknowledgements: [{ employeeId: 3, at: '2026-11-12' }] },
    { id: 2, title: 'Expenses policy', fileName: 'e.pdf', category: 'Policy', mimeType: 'application/pdf', size: 700, uploadedAt: '2026-05-10', uploadedBy: 'Alex Morgan' },
    { id: 3, employeeId: 2, title: 'Payslip - November', fileName: 'p.pdf', category: 'Payslip', mimeType: 'application/pdf', size: 712, uploadedAt: '2026-11-25', uploadedBy: 'Alex Morgan' },
    { id: 4, employeeId: 2, title: 'Passport', fileName: 'pp.pdf', category: 'Identity', mimeType: 'application/pdf', size: 600, uploadedAt: '2026-10-01', uploadedBy: 'Charlotte Test', uploadedById: 2, expiresAt: offsetDays(10) },
    { id: 5, employeeId: 3, title: 'Contract', fileName: 'k.pdf', category: 'Contract', mimeType: 'application/pdf', size: 800, uploadedAt: '2026-01-01', uploadedBy: 'Alex Morgan' },
  ];

  beforeEach(() => {
    service = {
      getDocuments: jasmine.createSpy('getDocuments').and.returnValue(of(docs)),
      upload: jasmine.createSpy('upload').and.returnValue(of({})),
      remove: jasmine.createSpy('remove').and.returnValue(of({})),
      acknowledge: jasmine.createSpy('acknowledge').and.returnValue(of({})),
      getFile: jasmine.createSpy('getFile').and.returnValue(of({ blob: new Blob(['x']), fileName: 'p.pdf' })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: DocumentService, useValue: service },
        { provide: EmployeeService, useValue: { getEmployees: () => of([{ id: 2, firstName: 'Charlotte', lastName: 'Test' }, { id: 3, firstName: 'Liam', lastName: 'Test' }]) } },
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
  });

  const render = async (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(DocumentsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const titles = (section: string) => Array.from(el().querySelectorAll(`[aria-labelledby="${section}"] .title`)).map((t) => t.textContent!.trim());

  describe('for an employee', () => {
    beforeEach(() => render('Employee', 2));

    it('should list policies to acknowledge first, and their own documents', () => {
      expect(titles('policies-title')).toEqual(['Code of conduct', 'Expenses policy']);
      expect(titles('mine-title')).toEqual(['Payslip - November', 'Passport']);
      expect(el().querySelector('#mine-title')!.textContent).toBe('Your documents');
      expect(el().querySelector('[aria-labelledby="mine-title"] .badge')!.textContent).toContain('Expires in 10 days');
    });

    it('should acknowledge a policy and download a file', () => {
      (el().querySelector('[aria-labelledby="policies-title"] .btn-primary') as HTMLButtonElement).click();
      expect(service['acknowledge']).toHaveBeenCalledWith(1);
      spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
      spyOn(HTMLAnchorElement.prototype, 'click');
      (el().querySelector('[aria-labelledby="mine-title"] .title') as HTMLButtonElement).click();
      expect(service['getFile']).toHaveBeenCalledWith(3);
      expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();
    });

    it('should only let them remove what they uploaded themselves', () => {
      const removable = Array.from(el().querySelectorAll('[aria-labelledby="mine-title"] li')).filter((li) => li.querySelector('.btn-quiet-danger'));
      expect(removable.map((li) => li.querySelector('.title')!.textContent!.trim())).toEqual(['Passport']);
      expect(el().querySelector('[aria-labelledby="policies-title"] .btn-quiet-danger')).toBeNull();
    });

    it('should offer only the self-service categories, and check the file before sending', () => {
      component.openUpload(2);
      expect(component.categories()).toEqual(['Identity', 'Certificate', 'Other']);
      const html = '<script>x</script>';
      component.patch({ title: 'Mine', category: 'Certificate', file: { name: 'cert.pdf', type: 'application/pdf', size: html.length, content: `data:application/pdf;base64,${btoa(html)}` } });
      fixture.detectChanges();
      expect(el().querySelector('dialog .problem')!.textContent).toContain("That file isn't really a PDF.");
      component.upload();
      expect(service['upload']).not.toHaveBeenCalled();

      const pdf = makePdf();
      component.patch({ file: { name: 'C:\\\\docs\\\\cert.pdf', type: 'application/pdf', size: pdf.length, content: `data:application/pdf;base64,${btoa(pdf)}` } });
      component.upload();
      expect(service['upload']).toHaveBeenCalledWith(jasmine.objectContaining({ employeeId: 2, title: 'Mine', category: 'Certificate', fileName: 'cert.pdf' }));
    });
  });

  describe('for HR', () => {
    beforeEach(() => render('HR Administrator'));

    it("should show how many have acknowledged, and anyone's documents on request", () => {
      expect(el().querySelector('[aria-labelledby="policies-title"] .muted')!.textContent).toContain('1 of 2 acknowledged');
      expect(el().querySelector('#mine-title')).toBeNull();
      component.person.set(3);
      fixture.detectChanges();
      expect(el().querySelector('#mine-title')!.textContent).toBe("Liam Test's documents");
      expect(titles('mine-title')).toEqual(['Contract']);
    });

    it('should publish a policy that everyone has to acknowledge', () => {
      component.openUpload(null);
      const pdf = makePdf();
      component.patch({ title: 'Remote work', file: { name: 'remote.pdf', type: 'application/pdf', size: pdf.length, content: `data:application/pdf;base64,${btoa(pdf)}` } });
      component.upload();
      expect(service['upload']).toHaveBeenCalledWith(jasmine.objectContaining({ category: 'Policy', requiresAcknowledgement: true }));
      expect(service['upload'].calls.mostRecent().args[0].employeeId).toBeUndefined();
    });

    it("should open on a person from a profile", () => {
      fixture.componentRef.setInput('employeeId', '2');
      fixture.detectChanges();
      expect(component.shownPerson()).toBe(2);
    });

    it('should say why an upload was refused', () => {
      service['upload'].and.returnValue(throwError(() => new HttpErrorResponse({ status: 413, error: { message: 'Document storage is full.' } })));
      component.openUpload(null);
      const pdf = makePdf();
      component.patch({ title: 'X', file: { name: 'x.pdf', type: 'application/pdf', size: pdf.length, content: `data:application/pdf;base64,${btoa(pdf)}` } });
      component.upload();
      fixture.detectChanges();
      expect(el().querySelector('.alert-error')!.textContent).toContain('Document storage is full.');
    });
  });
});
