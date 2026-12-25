import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LearningOverviewComponent } from './learning-overview.component';
import { LearningMocks, createLearningMocks, provideLearningTesting } from 'src/testing/learning.mock';

describe('LearningOverviewComponent', () => {
  let fixture: ComponentFixture<LearningOverviewComponent>;
  let component: LearningOverviewComponent;
  let mocks: LearningMocks;

  const render = async (canManage = true, canAssign = true, employeeId?: number, orgWide = canAssign) => {
    mocks = createLearningMocks();
    TestBed.configureTestingModule({ providers: provideLearningTesting(mocks, canManage, canAssign, employeeId, orgWide) });
    fixture = TestBed.createComponent(LearningOverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const courseTitles = () => Array.from(el().querySelectorAll('.course h3')).map((h) => h.textContent!.trim());

  it('should show the learning figures', async () => {
    await render();
    const stats = Array.from(el().querySelectorAll('.stat')).map((stat) => [
      stat.querySelector('dt')!.textContent!.trim(),
      stat.querySelector('.stat-value')!.textContent!.trim(),
    ]);
    expect(stats).toEqual([
      ['Overdue', '1'],
      ['Active assignments', '3'],
      ['Mandatory training', '33%'],
      ['All training', '25%'],
    ]);
  });

  it('should list overdue training with the employee and course', async () => {
    await render();
    const items = el().querySelectorAll('.list li');
    expect(items.length).toBe(1);
    expect(items[0].textContent).toContain('Grace Hopper');
    expect(items[0].textContent).toContain('Security Basics');
  });

  it('should chart completion only for courses with enrollments', async () => {
    await render();
    const labels = Array.from(el().querySelectorAll('app-bar-list .label')).map((l) => l.textContent!.trim());
    const values = Array.from(el().querySelectorAll('app-bar-list .value')).map((v) => v.textContent!.trim());
    expect(labels).toEqual(['Security Basics', 'Angular Workshop']);
    expect(values).toEqual(['33%', '0%']);
    // The colour alone doesn't carry it: the sentence says what the marked bar means.
    expect(Array.from(el().querySelectorAll('app-bar-list .is-highlight .label')).map((l) => l.textContent!.trim())).toEqual(['Security Basics']);
    expect(el().querySelector('.takeaway')!.textContent).toContain('Security Basics is the mandatory course furthest behind.');
  });

  it('should list every course in the catalog with how many have finished it', async () => {
    await render();
    expect(courseTitles()).toEqual(['Security Basics', 'Angular Workshop', 'Leading Teams']);
    expect(el().querySelector('.course')!.textContent).toContain('1 of 3 complete');
    expect(el().querySelector('.course .badge')!.textContent).toContain('Mandatory');
  });

  it('should filter the catalog by search and category', async () => {
    await render();
    component.search.set('signals');
    fixture.detectChanges();
    expect(courseTitles()).toEqual(['Angular Workshop']);

    component.search.set('');
    component.categoryFilter.set('Leadership');
    fixture.detectChanges();
    expect(courseTitles()).toEqual(['Leading Teams']);
  });

  it('should take the category filter from the route', async () => {
    await render();
    fixture.componentRef.setInput('category', 'Compliance');
    fixture.detectChanges();
    expect(courseTitles()).toEqual(['Security Basics']);
  });

  it('should only offer "Create course" to people who can manage courses', async () => {
    await render(true);
    expect(el().textContent).toContain('Create course');
    TestBed.resetTestingModule();

    await render(false);
    expect(el().textContent).not.toContain('Create course');
  });

  describe('for a learner', () => {
    it('should list only their own overdue training', async () => {
      await render(false, false, 2);
      expect(el().textContent).toContain('Your overdue training');
      const items = el().querySelectorAll('.list li');
      expect(items.length).toBe(1);
      expect(items[0].textContent).toContain('Grace Hopper');
    });

    it('should say when they are on track, whoever else is behind', async () => {
      await render(false, false, 1);
      expect(el().querySelectorAll('.list li').length).toBe(0);
      expect(el().textContent).toContain('Nothing overdue. You are on track.');
    });
  });

  describe('for a lead', () => {
    it("should list their own team's overdue training", async () => {
      // Ada leads Grace, whose security training is overdue.
      await render(false, true, 1, false);
      expect(el().textContent).toContain("Your team's overdue training");
      const items = el().querySelectorAll('.list li');
      expect(items.length).toBe(1);
      expect(items[0].textContent).toContain('Grace Hopper');
    });

    it("should leave another team's overdue training out", async () => {
      await render(false, true, 3, false);
      expect(el().querySelectorAll('.list li').length).toBe(0);
    });
  });
});
