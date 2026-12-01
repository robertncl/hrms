import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { SurveyMocks, createSurveyMocks, provideSurveyTesting } from 'src/testing/surveys.mock';
import { SurveysComponent } from './surveys.component';

describe('SurveysComponent', () => {
  let fixture: ComponentFixture<SurveysComponent>;
  let mocks: SurveyMocks;

  beforeEach(() => {
    mocks = createSurveyMocks();
    TestBed.configureTestingModule({ providers: provideSurveyTesting(mocks) });
  });

  const render = async (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(SurveysComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const headings = () => Array.from(el().querySelectorAll('.card-header h2')).map((h) => h.textContent);

  it('should group surveys, and ask an employee to answer the open one', async () => {
    mocks.surveys.splice(2, 1);
    await render('Employee', 15);
    expect(headings()).toEqual(['Open now', 'Closed']);
    expect(el().querySelector('a.btn-primary')!.textContent).toContain('Answer');
    expect(el().querySelector('.rate')).toBeNull();
  });

  it('should show HR drafts and response rates, and start a pulse from the template', async () => {
    await render('HR Administrator');
    expect(headings()).toEqual(['Open now', 'Drafts', 'Closed']);
    expect(el().querySelector('.rate')!.textContent).toContain('9 of 18 answered');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    (el().querySelector('.page-actions button') as HTMLButtonElement).click();
    expect(mocks.service.create).toHaveBeenCalledWith(jasmine.objectContaining({ audience: 'Everyone' }));
    expect(mocks.service.create.calls.mostRecent().args[0].questions.length).toBe(10);
    expect(navigate).toHaveBeenCalledWith(['/surveys', 9]);
  });
});
