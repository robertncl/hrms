import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { SurveyMocks, createSurveyMocks, provideSurveyTesting, resultsFixture } from 'src/testing/surveys.mock';
import { SurveyComponent } from './survey.component';

describe('SurveyComponent', () => {
  let fixture: ComponentFixture<SurveyComponent>;
  let component: SurveyComponent;
  let mocks: SurveyMocks;

  beforeEach(() => {
    mocks = createSurveyMocks();
    TestBed.configureTestingModule({ providers: provideSurveyTesting(mocks) });
  });

  const render = async (id: number, role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(SurveyComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('id', String(id));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => el().querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim();

  describe('answering an open survey', () => {
    beforeEach(() => render(2, 'Employee', 15));

    it('should say it is anonymous, ask each question, and keep results back', () => {
      expect(text('.alert-info')).toContain('Anonymous: your answers are stored without your name');
      expect(el().querySelectorAll('fieldset.choice').length).toBe(2);
      expect(el().querySelectorAll('fieldset.choice')[0].querySelectorAll('input').length).toBe(5);
      expect(el().querySelectorAll('fieldset.choice')[1].querySelectorAll('input').length).toBe(11);
      expect(el().querySelector('#results-title')).toBeNull();
      expect(mocks.service.getResults).not.toHaveBeenCalled();
    });

    it('should send only once every score is given, comment optional', () => {
      const send = () => el().querySelector('form.answer button[type="submit"]') as HTMLButtonElement;
      expect(send().disabled).toBeTrue();
      component.answer('q1', 4);
      fixture.detectChanges();
      expect(text('.problem')).toBe('Answer “Recommend ACME?”');
      component.answer('enps', 9);
      component.answer('comment', 'More focus time');
      fixture.detectChanges();
      expect(send().disabled).toBeFalse();
      send().click();
      expect(mocks.service.respond).toHaveBeenCalledWith(2, { q1: 4, enps: 9, comment: 'More focus time' });
      fixture.detectChanges();
      expect(text('.alert-info')).toContain('Thanks: your answers are in, anonymously.');
    });

    it('should drop a comment cleared again', () => {
      component.answer('comment', 'x');
      component.answer('comment', '');
      expect(component.answers()).toEqual({});
    });

    it('should show why answers were refused', () => {
      mocks.service.respond.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: "You've already answered this survey." } })));
      component.answer('q1', 4);
      component.answer('enps', 9);
      component.submit();
      fixture.detectChanges();
      expect(text('.alert-error')).toBe("You've already answered this survey.");
    });
  });

  it('should thank someone who answered, with how many have', async () => {
    mocks.surveys[1].responded = true;
    await render(2, 'Employee', 15);
    expect(text('.card p')).toContain('Thanks: your answers are in. Results are shared once the survey closes');
    expect(text('.card p')).toContain('9 of 18 people have answered so far.');
  });

  it('should show everyone the results once closed, without comments', async () => {
    mocks.service.getResults.and.returnValue(of({ ...resultsFixture, comments: [] }));
    await render(1, 'Employee', 15);
    expect(Array.from(el().querySelectorAll('.enps div')).map((d) => Array.from(d.children).map((c) => c.textContent!.trim()).join(' ')))
      .toEqual(['eNPS +21', 'Promoters (9–10) 43%', 'Passives (7–8) 35%', 'Detractors (0–6) 22%']);
    expect(text('.statements li span')).toBe('I know what is expected of me.');
    expect(text('.data-table tbody tr')).toContain('Engineering');
    expect(el().textContent).toContain('1 department is left out so that no group of fewer than 3 answers can be seen or worked out.');
    expect(el().querySelector('.comments')).toBeNull();
  });

  it('should say when too few have answered to show anything', async () => {
    mocks.service.getResults.and.returnValue(of({ surveyId: 1, responses: 2, eligible: 18, hidden: true, questions: [], byDepartment: [], hiddenGroups: 1, comments: [] }));
    await render(1, 'Employee', 15);
    expect(text('[aria-labelledby="results-title"] .empty-state')).toContain('Results show once at least 3 people have answered');
  });

  describe('for HR', () => {
    it('should show results so far, with comments, and close the survey', async () => {
      await render(2, 'HR Administrator');
      expect(text('#results-title')).toBe('Results so far');
      expect(text('.comments li')).toBe('Fewer meetings');
      (Array.from(el().querySelectorAll('.page-actions button')).find((b) => b.textContent!.includes('Close now')) as HTMLButtonElement).click();
      expect(mocks.service.update).toHaveBeenCalledWith(2, { status: 'Closed' });
    });

    it('should edit a draft, checking it, then open it', async () => {
      await render(3, 'HR Administrator');
      expect(el().querySelector('#edit-title')).not.toBeNull();
      component.addQuestion();
      fixture.detectChanges();
      expect(text('.problem')).toBe('Write each question (up to 200 characters).');
      component.setQuestion(1, { text: 'I can focus in the office.', kind: 'scale' });
      component.patch({ audience: 'Design', description: '  ' });
      component.saveDraft(true);
      expect(mocks.service.update).toHaveBeenCalledWith(3, jasmine.objectContaining({
        status: 'Open', audience: 'Design', description: undefined,
        questions: [jasmine.objectContaining({ id: 'q1' }), { id: 'q2', kind: 'scale', text: 'I can focus in the office.' }],
      }));
    });

    it('should delete a draft and go back to the list', async () => {
      await render(3, 'HR Administrator');
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      component.remove();
      expect(mocks.service.remove).toHaveBeenCalledWith(3);
      expect(navigate).toHaveBeenCalledWith(['/surveys']);
    });
  });

  it('should say when the survey is not there', async () => {
    mocks.service.getSurvey.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    await render(9, 'Employee', 15);
    expect(text('h1')).toBe('Survey not found');
  });
});
