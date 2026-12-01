import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { PerformanceMocks, createPerformanceMocks, providePerformanceTesting } from 'src/testing/performance.mock';
import { ReviewComponent } from './review.component';

describe('ReviewComponent', () => {
  let fixture: ComponentFixture<ReviewComponent>;
  let component: ReviewComponent;
  let mocks: PerformanceMocks;

  beforeEach(() => {
    mocks = createPerformanceMocks();
    TestBed.configureTestingModule({ providers: providePerformanceTesting(mocks) });
  });

  /** Opens review `id` as someone signed in with `role`. */
  const render = async (id: number, role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(ReviewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('id', String(id));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => el().querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim();
  /** The review forms open on the page (the goal dialog has its own, left out). */
  const forms = () => Array.from(el().querySelectorAll('section.card > form')).map((f) => f.closest('section')!.querySelector('h2')!.textContent!.trim());
  const current = () => text('.steps [aria-current="step"]');

  describe('for the person themselves', () => {
    beforeEach(() => render(3, 'Employee', 3));

    it("should ask them for their self review, and say where the manager's will appear", () => {
      expect(text('h1')).toBe('Your year-end');
      expect(current()).toBe('Self review');
      expect(forms()).toEqual(['Self review']);
      expect(el().textContent).toContain("Your manager's review appears here once it's shared with you.");
      expect(el().textContent).toContain('Submitting sends it to Olivia Test.');
    });

    it('should save a draft, then submit once everything is filled in', () => {
      component.patch('self', { highlights: 'Shipped the onboarding project.' });
      fixture.detectChanges();
      expect(text('.problem')).toBe('Choose a rating before you submit.');
      expect((el().querySelector('section.card > form button[type="submit"]') as HTMLButtonElement).disabled).toBeTrue();

      component.save('self', false);
      expect(mocks.service.saveSelf).toHaveBeenCalledWith(3, { rating: undefined, highlights: 'Shipped the onboarding project.', growth: '' }, false);
      fixture.detectChanges();
      expect(text('.alert-info')).toBe('Draft saved. Only you can see it.');

      component.patch('self', { rating: 4, growth: 'Take on more.' });
      component.save('self', true);
      expect(mocks.service.saveSelf.calls.mostRecent().args).toEqual([3, { rating: 4, highlights: 'Shipped the onboarding project.', growth: 'Take on more.' }, true]);
      fixture.detectChanges();
      expect(text('.alert-info')).toBe('Submitted. Olivia Test can now write their side.');
      expect(mocks.service.getReview).toHaveBeenCalledTimes(3);
    });

    it("should let them update their own goals", () => {
      expect(text('#goals-title')).toBe('Your goals');
      expect(el().querySelector('app-goal-list button.add')).not.toBeNull();
    });
  });

  it('should let a person acknowledge a shared review, and show both sides', async () => {
    await render(4, 'Employee', 4);
    expect(current()).toBe('Shared');
    expect(text('.callout strong')).toBe('Your review has been shared');
    expect(Array.from(el().querySelectorAll('.answers')).length).toBe(2);

    (el().querySelector('.callout button') as HTMLButtonElement).click();
    expect(mocks.service.acknowledge).toHaveBeenCalledWith(4);
  });

  describe("for a lead, on a report's review", () => {
    beforeEach(() => render(2, 'Team Lead', 1));

    it('should show the self review and ask for theirs', () => {
      expect(text('h1')).toBe('Liam Test');
      expect(current()).toBe('Manager review');
      expect(forms()).toEqual(["Manager's review"]);
      expect(text('.answers')).toContain('4 · Exceeds expectations');
      expect(el().textContent).toContain('Submitting shares the review with Liam.');
    });

    it('should share the review', () => {
      component.patch('manager', { rating: 5, highlights: 'Great half.', growth: 'Lead more.' });
      fixture.detectChanges();
      (el().querySelector('section.card > form button[type="submit"]') as HTMLButtonElement).click();
      expect(mocks.service.saveManager).toHaveBeenCalledWith(2, { rating: 5, highlights: 'Great half.', growth: 'Lead more.' }, true);
      fixture.detectChanges();
      expect(text('.alert-info')).toBe('Shared with Liam.');
    });

    it('should show why the API refused', () => {
      mocks.service.saveManager.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'This review has already been shared.' } })));
      component.patch('manager', { rating: 5, highlights: 'a', growth: 'b' });
      component.save('manager', true);
      fixture.detectChanges();
      expect(text('.alert-error')).toBe('This review has already been shared.');
    });

    it("should let them update the report's goals", () => {
      expect(text('#goals-title')).toBe("Liam's goals");
      expect(el().querySelectorAll('app-goal-list .goal').length).toBe(2);
      expect(el().querySelector('app-goal-list button.add')).not.toBeNull();
    });
  });

  it("should wait for the self review before a lead can write theirs", async () => {
    await render(3, 'Team Lead', 1);
    expect(forms()).toEqual([]);
    expect(el().textContent).toContain("Charlotte hasn't submitted a self review yet.");
    expect(el().textContent).toContain('Opens once Charlotte submits a self review, or after');
  });

  it('should leave a closed cycle read-only', async () => {
    await render(1, 'Team Lead', 1);
    expect(forms()).toEqual([]);
    expect(el().textContent).toContain('This cycle is closed, so the review can no longer change.');
    expect(current()).toBe('Acknowledged');
  });

  it('should say when the review is not there', async () => {
    mocks.service.getReview.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    await render(99, 'Employee', 3);
    expect(text('h1')).toBe('Review not found');
  });
});
