import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { AuditEntry } from 'src/app/infrastructure/types/audit';
import { AuditService } from 'src/app/services/audit.service';
import { AuthService } from 'src/app/services/auth.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { grantRole } from 'src/testing/roles';
import { AuditLogComponent } from './audit-log.component';

describe('AuditLogComponent', () => {
  let fixture: ComponentFixture<AuditLogComponent>;
  let component: AuditLogComponent;
  let getEntries: jasmine.Spy;

  const entry = (id: number, extra: Partial<AuditEntry> = {}): AuditEntry => ({
    id, at: '2026-11-30T10:15:00.000Z', actor: 'Olivia Bennett', actorRole: 'Team Lead', action: 'Updated',
    entity: 'time-off-requests', entityId: 4, employeeId: 2, summary: `Entry ${id}`,
    changes: [{ field: 'status', from: 'Pending', to: 'Approved' }], ...extra,
  });
  /** Rebuilt for each test: one of them changes an entry. */
  let all: AuditEntry[] = [];

  beforeEach(async () => {
    all = Array.from({ length: 60 }, (_, i) => entry(60 - i));
    getEntries = jasmine.createSpy('getEntries').and.callFake((q: { offset?: number; limit?: number }) =>
      of({ total: all.length, entries: all.slice(q.offset ?? 0, (q.offset ?? 0) + (q.limit ?? 50)) }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuditService, useValue: { getEntries } },
        { provide: EmployeeService, useValue: { getEmployees: () => of([{ id: 2, firstName: 'Liam', lastName: 'Chen' }]) } },
        { provide: AuthService, useValue: { currentUser: signal(null) } },
      ],
    });
    grantRole('HR Administrator');
    fixture = TestBed.createComponent(AuditLogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;

  it('should list the newest entries with who, what and the field changes', () => {
    const items = el().querySelectorAll('.log li');
    expect(items.length).toBe(50);
    expect(items[0].querySelector('strong')!.textContent).toBe('Entry 60');
    expect(items[0].textContent).toContain('Olivia Bennett · Team Lead · Time off #4');
    expect(Array.from(items[0].querySelectorAll('.changes tbody tr > *')).map((c) => c.textContent)).toEqual(['status', 'Pending', 'Approved']);
    expect(el().querySelector('.page-header p')!.textContent).toContain('60 entries in all.');
  });

  it('should load more on request', async () => {
    (el().querySelector('.more') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el().querySelectorAll('.log li').length).toBe(60);
    expect(el().querySelector('.more')).toBeNull();
  });

  it('should ask again from the start when a filter changes', async () => {
    getEntries.calls.reset();
    component.action.set('Refused');
    component.person.set('2');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(getEntries).toHaveBeenCalledWith(jasmine.objectContaining({ action: 'Refused', employeeId: 2, offset: 0, limit: 50 }));
    fixture.detectChanges();
    expect(el().querySelector('.page-header p')!.textContent).toContain('match.');

    component.clear();
    fixture.detectChanges();
    expect(component.filtered()).toBeFalse();
  });

  it('should wait for a pause in typing before searching', () => {
    // debounceTime reads the date as well as setting timers.
    jasmine.clock().install().mockDate(new Date());
    try {
      getEntries.calls.reset();
      for (const text of ['l', 'li', 'lia']) component.type(text);
      jasmine.clock().tick(249);
      fixture.detectChanges();
      expect(getEntries).not.toHaveBeenCalled();
      jasmine.clock().tick(1);
      fixture.detectChanges();
      expect(getEntries).toHaveBeenCalledTimes(1);
      expect(getEntries).toHaveBeenCalledWith(jasmine.objectContaining({ q: 'lia', offset: 0 }));
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should ignore a late answer to earlier filters', () => {
    const slow = new Subject<unknown>();
    getEntries.and.returnValue(slow);
    component.action.set('Refused');
    fixture.detectChanges();
    getEntries.and.returnValue(of({ total: 1, entries: [entry(7)] }));
    component.action.set('Created');
    fixture.detectChanges();
    slow.next({ total: 1, entries: [entry(99)] });
    expect(component.entries().map((e) => e.id)).toEqual([7]);
  });

  it("should open on a person from a profile's History link", async () => {
    getEntries.calls.reset();
    fixture.componentRef.setInput('employeeId', '2');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(getEntries).toHaveBeenCalledWith(jasmine.objectContaining({ employeeId: 2 }));
  });

  it('should mark refusals', async () => {
    all[0] = entry(60, { action: 'Refused', summary: 'Refused: no' });
    component.q.set(' ');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el().querySelector('.log li')!.classList).toContain('is-refused');
    expect(el().querySelector('.log li .badge')!.classList).toContain('badge-critical');
  });

  it('should explain when the log is refused', async () => {
    getEntries.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403, error: { message: "Your role can't read the audit log." } })));
    component.q.set('x');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el().querySelector('.alert-error')!.textContent).toContain("can't read the audit log");
  });
});
