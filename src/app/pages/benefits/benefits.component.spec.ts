import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { createBenefitPlans } from 'src/app/demo/demo-benefits';
import { BenefitElection, EnrollmentWindow } from 'src/app/infrastructure/types/benefits';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { BenefitsService } from 'src/app/services/benefits.service';
import { CompensationService } from 'src/app/services/compensation.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { offsetDate } from 'src/app/shared/functions/journeys';
import { grantRole } from 'src/testing/roles';
import { BenefitsComponent } from './benefits.component';

describe('BenefitsComponent', () => {
  let fixture: ComponentFixture<BenefitsComponent>;
  let component: BenefitsComponent;
  const currentUser = signal<User | null>(null);
  const today = toIsoDate(new Date());
  let windows: EnrollmentWindow[];
  let elections: BenefitElection[];
  let service: Record<string, jasmine.Spy>;

  const people = [
    { id: 1, firstName: 'Olivia', lastName: 'Test', location: 'London', startDate: '2020-01-01' },
    { id: 15, firstName: 'Charlotte', lastName: 'Test', location: 'London', startDate: '2026-01-01' },
  ];

  beforeEach(() => {
    windows = [{ id: 2, name: '2027 open enrollment', opensAt: offsetDate(today, -3), closesAt: offsetDate(today, 9), effectiveFrom: offsetDate(today, 30) }];
    elections = [
      { id: 1, employeeId: 15, category: 'Health', planId: 1, coverage: 'Just me', effectiveFrom: '2026-01-01', submittedAt: '2026-01-01', reason: 'New joiner' },
      { id: 2, employeeId: 15, category: 'Pension', planId: 7, coverage: 'Just me', pensionPercent: 6, effectiveFrom: '2026-01-01', submittedAt: '2026-01-01', reason: 'New joiner' },
      { id: 3, employeeId: 1, category: 'Health', planId: 2, coverage: 'Me and partner', dependants: [{ name: 'Sam', relationship: 'Partner', dateOfBirth: '1984-06-02' }], effectiveFrom: '2026-01-01', submittedAt: '2026-01-01', reason: 'x' },
    ];
    service = {
      getPlans: jasmine.createSpy('getPlans').and.returnValue(of(createBenefitPlans())),
      getWindows: jasmine.createSpy('getWindows').and.callFake(() => of(windows)),
      getElections: jasmine.createSpy('getElections').and.callFake((id?: number) => of(id === undefined ? elections : elections.filter((e) => e.employeeId === id))),
      getSpecialEnrollments: jasmine.createSpy('getSpecialEnrollments').and.returnValue(of([])),
      choose: jasmine.createSpy('choose').and.returnValue(of({})),
      addWindow: jasmine.createSpy('addWindow').and.returnValue(of({})),
      grantSpecialEnrollment: jasmine.createSpy('grantSpecialEnrollment').and.returnValue(of({})),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BenefitsService, useValue: service },
        { provide: EmployeeService, useValue: { getEmployees: () => of(people) } },
        { provide: CompensationService, useValue: { getSalaryChanges: (id: number) => of([{ id: 1, employeeId: id, effectiveDate: '2025-01-01', baseSalary: 42_000, currency: 'GBP', reason: 'New hire', status: 'Approved' }]) } },
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
  });

  const render = async (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(BenefitsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => Array.from(el().querySelectorAll('.choices li')).map((li) => li.querySelector('.what strong')!.textContent!.trim());

  describe('for an employee', () => {
    beforeEach(() => render('Employee', 15));

    it('should show their choices, what they cost and what ACME adds', () => {
      expect(rows()).toEqual(['Essential health', 'Not chosen yet', 'Not chosen yet', 'Not chosen yet', 'ACME pension: 6% of salary']);
      expect(Array.from(el().querySelectorAll('.totals strong')).map((s) => s.textContent)).toEqual(['£210', '£267']);
      expect(el().querySelector('.alert-info')!.textContent).toContain('You can change your benefits until');
    });

    it('should choose dental for them and a partner, needing the partner first', () => {
      component.openChoice('Dental');
      component.pickPlan(createBenefitPlans()[2]);
      component.setCoverage('Me and partner');
      fixture.detectChanges();
      expect(el().querySelector('dialog .preview')!.textContent).toContain("Give each dependant's name");
      component.setDependant(0, { name: ' Alex ', dateOfBirth: '1995-04-12' });
      fixture.detectChanges();
      expect(el().querySelector('dialog .preview')!.textContent).toContain('You pay £18 a month.');
      component.choose();
      expect(service['choose']).toHaveBeenCalledWith({
        employeeId: 15, category: 'Dental', planId: 3, coverage: 'Me and partner',
        dependants: [{ name: 'Alex', relationship: 'Partner', dateOfBirth: '1995-04-12' }],
      });
    });

    it('should drop dependants a smaller coverage can no longer include', () => {
      component.openChoice('Dental');
      component.pickPlan(createBenefitPlans()[2]);
      component.setCoverage('Family');
      expect(component.draft()!.dependants.map((d) => d.relationship)).toEqual(['Partner', 'Child']);
      component.setCoverage('Me and children');
      expect(component.draft()!.dependants.map((d) => d.relationship)).toEqual(['Child']);
    });

    it('should opt out, and set a pension contribution', () => {
      component.openChoice('Vision');
      component.patch({ planId: null, dependants: [] });
      component.choose();
      expect(service['choose']).toHaveBeenCalledWith({ employeeId: 15, category: 'Vision' });

      component.openChoice('Pension');
      expect(component.draft()!.pensionPercent).toBe(6);
      component.patch({ pensionPercent: 8 });
      expect(component.draftCost()).toEqual({ employee: 280, employer: 175 });
      component.choose();
      expect(service['choose']).toHaveBeenCalledWith({ employeeId: 15, category: 'Pension', planId: 7, coverage: 'Just me', pensionPercent: 8 });
    });

    it('should say why a choice was refused', () => {
      service['choose'].and.returnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: "Your benefits can't change right now." } })));
      component.openChoice('Vision');
      component.patch({ planId: null, dependants: [] });
      component.choose();
      fixture.detectChanges();
      expect(el().querySelector('.alert-error')!.textContent).toContain("can't change right now");
    });
  });

  it('should lock choices outside any window', async () => {
    windows = [];
    await render('Employee', 15);
    expect(el().querySelector('.alert')!.textContent).toContain('Your benefits are fixed for now.');
    expect(el().querySelector('.choices button')).toBeNull();
  });

  describe('for HR', () => {
    beforeEach(() => render('HR Administrator'));

    it("should show the window, and anyone's choices on request", async () => {
      expect(el().querySelector('[aria-labelledby="enrollment-title"]')!.textContent).toContain('2027 open enrollment is open until');
      expect(el().querySelector('.choices')).toBeNull();
      component.person.set(1);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el().querySelector('#choices-title')!.textContent).toBe("Olivia Test's choices");
      expect(el().querySelector('.choices li')!.textContent).toContain('Covers Sam');
    });

    it('should open a window and a life-event window', async () => {
      component.openWindowDialog();
      component.windowForm.set({ name: '2028 open enrollment', opensAt: offsetDate(today, 300), closesAt: offsetDate(today, 314), effectiveFrom: offsetDate(today, 330) });
      component.addWindow();
      expect(service['addWindow']).toHaveBeenCalledWith(jasmine.objectContaining({ name: '2028 open enrollment' }));

      component.person.set(15);
      fixture.detectChanges();
      await fixture.whenStable();
      component.openLifeEvent();
      component.grantLifeEvent();
      expect(service['grantSpecialEnrollment']).toHaveBeenCalledWith({ employeeId: 15, reason: 'New baby or adoption', until: offsetDate(today, 30) });
    });
  });
});
