import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { JourneyMocks, createJourneyMocks, inDays, provideJourneyTesting } from 'src/testing/journeys.mock';
import { JourneysOverviewComponent } from './journeys-overview.component';

describe('JourneysOverviewComponent', () => {
  let fixture: ComponentFixture<JourneysOverviewComponent>;
  let component: JourneysOverviewComponent;
  let mocks: JourneyMocks;

  beforeEach(() => {
    mocks = createJourneyMocks();
    TestBed.configureTestingModule({ providers: provideJourneyTesting(mocks) });
  });

  const render = async (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(JourneysOverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => Array.from(el().querySelectorAll('.journey-row')).map((r) => r.textContent!.replace(/\s+/g, ' ').trim());

  it('should list journeys under way, soonest first, with progress and what is late', async () => {
    await render('Team Lead', 1);
    expect(el().querySelector('.page-header p')!.textContent).toBe('1 joining, 1 leaving. Each has a checklist for HR, their manager and themselves.');
    const [charlotte, elijah] = rows();
    expect(charlotte).toContain('Charlotte TestOnboarding Started');
    expect(charlotte).toContain('2 of 4 done · 1 overdue · 1 for you');
    expect(elijah).toContain('Elijah TestOffboarding Leaves');
    expect(elijah).toContain('0 of 3 done · 1 for you');
  });

  it('should show finished ones under Done', async () => {
    await render('Recruiter');
    component.tab.set('Completed');
    fixture.detectChanges();
    expect(rows().length).toBe(1);
    expect(rows()[0]).toContain('Mason Test');
  });

  it("should count HR's tasks as theirs for whoever runs journeys", async () => {
    await render('Recruiter');
    expect(rows()[1]).toContain('· 1 for you');
  });

  it('should let whoever runs journeys start one', async () => {
    await render('Recruiter');
    component.openStart();
    expect(component.form()).toEqual({ kind: 'Offboarding', employeeId: null, date: inDays(28) });
    component.setKind('Onboarding');
    expect(component.form().date).toBe(inDays(14));
    component.patch({ employeeId: 4 });
    component.start();
    expect(mocks.service.startJourney).toHaveBeenCalledWith({ employeeId: 4, kind: 'Onboarding', date: inDays(14) });
    fixture.detectChanges();
    expect(el().querySelector('.alert-info')!.textContent).toContain('Started onboarding for Mason.');
  });

  it('should say why a journey did not start', async () => {
    mocks.service.startJourney.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Mason already has onboarding under way.' } })));
    await render('Recruiter');
    component.openStart();
    component.patch({ employeeId: 4 });
    component.start();
    fixture.detectChanges();
    expect(el().querySelector('.alert-error')!.textContent).toContain('Mason already has onboarding under way.');
  });

  it("should not offer to start one to someone who doesn't run journeys", async () => {
    await render('Employee', 2);
    expect(el().querySelector('.page-actions')).toBeNull();
  });
});
