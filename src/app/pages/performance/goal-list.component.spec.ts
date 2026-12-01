import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createPerformanceMocks, perfGoals, providePerformanceTesting, PerformanceMocks } from 'src/testing/performance.mock';
import { GoalListComponent } from './goal-list.component';

describe('GoalListComponent', () => {
  let fixture: ComponentFixture<GoalListComponent>;
  let component: GoalListComponent;
  let mocks: PerformanceMocks;
  let changed: number;

  const render = (canEdit: boolean, goals = perfGoals().filter((g) => g.employeeId === 2)) => {
    fixture = TestBed.createComponent(GoalListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('goals', goals);
    fixture.componentRef.setInput('employeeId', 2);
    fixture.componentRef.setInput('canEdit', canEdit);
    changed = 0;
    component.changed.subscribe(() => changed++);
    fixture.detectChanges();
  };

  beforeEach(() => {
    mocks = createPerformanceMocks();
    TestBed.configureTestingModule({ providers: providePerformanceTesting(mocks) });
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const texts = (selector: string) => Array.from(el().querySelectorAll(selector)).map((n) => n.textContent!.replace(/\s+/g, ' ').trim());

  it('should list open goals soonest first, flag late ones, and show status in words', () => {
    render(false);
    expect(texts('.goal strong')).toEqual(['Mentor', 'Lead payroll']);
    expect(texts('.goal .badge')).toEqual(['At risk', 'On track']);
    expect(el().querySelector('.is-late')!.textContent).toContain('Was due');
    expect(texts('.goal p')).toEqual(['Weekly pairing.']);
  });

  it('should hide the controls from someone who can only read', () => {
    render(false);
    // The dialog's own buttons don't count: it can't be opened.
    expect(el().querySelectorAll('.goal button, :scope > button').length).toBe(0);
  });

  it('should add a goal for the person, checking it first', () => {
    render(true);
    component.openNew();
    component.patch({ title: '  Write the runbook  ' });
    fixture.detectChanges();
    expect(texts('dialog .problem')).toEqual([]);
    component.save();
    expect(mocks.service.addGoal).toHaveBeenCalledWith(jasmine.objectContaining({ employeeId: 2, title: 'Write the runbook', progress: 0, status: 'On track' }));
    expect(changed).toBe(1);
  });

  it('should update and remove a goal', () => {
    render(true);
    component.openEdit(perfGoals()[0]);
    component.patch({ progress: 85 });
    component.save();
    expect(mocks.service.updateGoal).toHaveBeenCalledWith(1, jasmine.objectContaining({ progress: 85, title: 'Lead payroll' }));
    component.openEdit(perfGoals()[0]);
    component.remove();
    expect(mocks.service.deleteGoal).toHaveBeenCalledWith(1);
    expect(changed).toBe(2);
  });

  it('should say why a goal cannot be saved', () => {
    render(true);
    component.openEdit(perfGoals()[0]);
    component.patch({ title: '' });
    fixture.detectChanges();
    expect(texts('dialog .problem')).toEqual(['Give the goal a title.']);
    component.save();
    expect(mocks.service.updateGoal).not.toHaveBeenCalled();
  });

  it('should say when there are none', () => {
    render(false, []);
    expect(texts('.empty-state')).toEqual(['No goals yet.']);
  });
});
