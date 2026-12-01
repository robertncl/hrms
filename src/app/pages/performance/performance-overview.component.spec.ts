import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { grantRole } from 'src/testing/roles';
import { PerformanceMocks, createPerformanceMocks, inDays, providePerformanceTesting } from 'src/testing/performance.mock';
import { PerformanceOverviewComponent } from './performance-overview.component';

describe('PerformanceOverviewComponent', () => {
  let fixture: ComponentFixture<PerformanceOverviewComponent>;
  let component: PerformanceOverviewComponent;
  let mocks: PerformanceMocks;

  beforeEach(() => {
    mocks = createPerformanceMocks();
    TestBed.configureTestingModule({ providers: providePerformanceTesting(mocks) });
  });

  const render = async (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    mocks.currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(PerformanceOverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  /** Text with each element's words kept apart. */
  const texts = (selector: string) => Array.from(el().querySelectorAll(selector)).map((n) =>
    Array.from(n.querySelectorAll('*')).filter((c) => !c.children.length).map((c) => c.textContent!.trim()).filter(Boolean).join(' ')
      || n.textContent!.replace(/\s+/g, ' ').trim());

  it('should say which cycle is open and when things are due', async () => {
    await render('Employee', 3);
    expect(texts('.page-header p')[0]).toMatch(/^Year-end is open: self reviews are due .+, manager reviews .+\.$/);
  });

  describe('for an employee', () => {
    beforeEach(() => render('Employee', 3));

    it('should show their goals and their reviews, with what is theirs to do', () => {
      expect(texts('[aria-labelledby="own-goals-title"] .goal strong')).toEqual(['Onboarding project']);
      expect(texts('[aria-labelledby="own-review-title"] li')).toEqual([jasmine.stringMatching(/^Year-end Write your self review by .+ Self review$/)]);
    });

    it('should not show a team or the cycle controls', () => {
      expect(el().querySelector('#team-title')).toBeNull();
      expect(el().querySelector('#cycles-title')).toBeNull();
      expect(el().querySelector('.page-actions')).toBeNull();
    });
  });

  describe('for a lead', () => {
    beforeEach(() => render('Team Lead', 1));

    it('should list their team with reviews waiting on them first', () => {
      expect(texts('#team-title')).toEqual(['Your team · Year-end']);
      const rows = texts('.team-row');
      expect(rows.length).toBe(2);
      expect(rows[0]).toContain('Liam Test');
      expect(rows[0]).toContain('2 goals · 1 at risk');
      expect(el().querySelectorAll('.team-row .btn')[0].textContent!.replace(/\s+/g, ' ').trim()).toBe('Write review for Liam Test');
      expect(rows[0]).toContain('Manager review');
      expect(rows[1]).toContain('Charlotte Test');
      expect(el().querySelectorAll('.team-row .btn')[1].textContent!.replace(/\s+/g, ' ').trim()).toBe('Open for Charlotte Test');
      expect(rows[1]).toContain('Self review');
    });

    it('should filter the team by stage', () => {
      component.stageFilter.set('Self review');
      fixture.detectChanges();
      expect(texts('.team-row .row-body a')).toEqual(['Charlotte Test']);
    });

    it('should not offer the cycle controls', () => {
      expect(el().querySelector('#cycles-title')).toBeNull();
    });
  });

  describe('for HR', () => {
    beforeEach(() => render('HR Administrator'));

    it('should show every cycle with its progress, and the ratings shared so far', () => {
      expect(texts('[aria-labelledby="cycles-title"] li')).toEqual([
        jasmine.stringMatching(/^Year-end .+ · 1 of 4 shared Open$/),
        jasmine.stringMatching(/^Mid-year .+ · 1 of 1 shared Closed$/),
      ]);
      expect(texts('app-bar-list li').map((t) => t.replace(/\s/g, ''))).toEqual([
        '1·Belowexpectations0', '2·Partlymeets0', '3·Meetsexpectations0', '4·Exceedsexpectations0', '5·Outstanding1',
      ]);
      expect(texts('#team-title')).toEqual(['Everyone · Year-end']);
    });

    it('should close the open cycle', () => {
      (el().querySelector('.page-actions button') as HTMLButtonElement).click();
      expect(mocks.service.closeCycle).toHaveBeenCalledWith(2);
    });

    it('should start a cycle when none is open, checking the dates', async () => {
      mocks.service.getCycles.and.returnValue(of([]));
      await render('HR Administrator');
      component.openStart();
      component.patchCycle({ name: 'Q1', managerReviewDue: inDays(1) });
      fixture.detectChanges();
      expect(texts('dialog .problem')).toEqual(['Manager reviews are due after self reviews.']);

      component.patchCycle({ managerReviewDue: inDays(30) });
      component.startCycle();
      expect(mocks.service.startCycle).toHaveBeenCalledWith(jasmine.objectContaining({ name: 'Q1', managerReviewDue: inDays(30) }));
    });
  });
});
