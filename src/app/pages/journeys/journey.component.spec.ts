import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { JourneyMocks, createJourneyMocks, inDays, provideJourneyTesting } from 'src/testing/journeys.mock';
import { JourneyComponent } from './journey.component';

describe('JourneyComponent', () => {
  let fixture: ComponentFixture<JourneyComponent>;
  let component: JourneyComponent;
  let mocks: JourneyMocks;

  beforeEach(() => {
    mocks = createJourneyMocks();
    TestBed.configureTestingModule({ providers: provideJourneyTesting(mocks) });
  });

  const render = async (id: number, role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(JourneyComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('id', String(id));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => el().querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim();
  const box = (title: string) =>
    Array.from(el().querySelectorAll('.tasks li')).find((li) => li.textContent!.includes(title))!.querySelector('input') as HTMLInputElement;

  describe('for the person', () => {
    beforeEach(() => render(1, 'Employee', 2));

    it('should show their checklist by phase, with progress', () => {
      expect(text('h1')).toBe('Your onboarding');
      expect(Array.from(el().querySelectorAll('.card-header h2')).map((h) => h.textContent)).toEqual(['Before day one', 'First months']);
      expect(text('[aria-label="Progress"] p')).toBe('2 of 4 tasks done. Next: Finish mandatory training, was due ' +
        new Date(`${inDays(-10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '.');
    });

    it('should let them tick only their own tasks, and mark late ones', () => {
      expect(box('Finish mandatory training').disabled).toBeFalse();
      expect(box('90-day review').disabled).toBeTrue();
      expect(box('Send the contract').disabled).toBeTrue();
      expect(Array.from(el().querySelectorAll('.tasks li')).find((li) => li.textContent!.includes('Finish'))!.querySelector('.late')!.textContent).toContain('Was due');
      expect(text('.tasks li .badge')).toBe('HR');

      box('Finish mandatory training').click();
      expect(mocks.service.setDone).toHaveBeenCalledWith(3, true);
    });

    it('should not offer the HR controls', () => {
      expect(el().querySelector('#add-title')).toBeNull();
      expect(el().textContent).not.toContain('Cancel onboarding');
    });
  });

  it("should let a manager tick the manager's tasks for someone below them", async () => {
    await render(2, 'Team Lead', 1);
    expect(text('h1')).toBe("Elijah Test's offboarding");
    expect(box('Plan the handover').disabled).toBeFalse();
    expect(box('Return laptop').disabled).toBeTrue();
    expect(box('Revoke access').disabled).toBeTrue();
  });

  describe('for whoever runs journeys', () => {
    beforeEach(() => render(2, 'Recruiter'));

    it('should let them tick anything, add a task and cancel', () => {
      expect(Array.from(el().querySelectorAll('.tasks input')).every((b) => !(b as HTMLInputElement).disabled)).toBeTrue();

      component.patchDraft({ title: ' Book a leaving lunch ', owner: 'Manager', dueDate: inDays(10) });
      component.addTask();
      expect(mocks.service.addTask).toHaveBeenCalledWith({ journeyId: 2, title: 'Book a leaving lunch', owner: 'Manager', dueDate: inDays(10) });

      (Array.from(el().querySelectorAll('.page-actions button')).find((b) => b.textContent!.includes('Cancel offboarding')) as HTMLButtonElement).click();
      expect(mocks.service.cancelJourney).toHaveBeenCalledWith(2);
    });

    it('should explain a refused change and put the box back', () => {
      mocks.service.setDone.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'This task is for HR.' } })));
      mocks.service.getJourney.calls.reset();
      component.toggle(mocks.tasks[6], true);
      fixture.detectChanges();
      expect(text('.alert-error')).toBe('This task is for HR.');
      expect(mocks.service.getJourney).toHaveBeenCalled();
    });

    it('should check a new task before adding it', () => {
      component.patchDraft({ title: 'x', dueDate: '' });
      fixture.detectChanges();
      expect(text('.problem')).toBe('Pick a due date.');
      component.addTask();
      expect(mocks.service.addTask).not.toHaveBeenCalled();
    });
  });

  it('should say when the journey is not there', async () => {
    mocks.service.getJourney.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    await render(9, 'Employee', 2);
    expect(text('h1')).toBe('Not found');
  });
});
