import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OnboardingPreparationComponent } from './onboarding-preparation.component';
import { createMockWorkflow, provideStageTesting } from 'src/testing/candidate-workflow.mock';
import { preStartChecks } from 'src/app/shared/functions/hiring';
import { grantRole } from 'src/testing/roles';

describe('OnboardingPreparationComponent', () => {
  let workflow: ReturnType<typeof createMockWorkflow>;
  let component: OnboardingPreparationComponent;
  let fixture: ComponentFixture<OnboardingPreparationComponent>;

  beforeEach(async () => {
    workflow = createMockWorkflow();
    await TestBed.configureTestingModule({
      imports: [OnboardingPreparationComponent],
      providers: provideStageTesting(workflow),
    }).compileComponents();

    grantRole('Recruiter');
    fixture = TestBed.createComponent(OnboardingPreparationComponent);
    component = fixture.componentInstance;
    component.candidateId = 5;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should accept a candidateId input', () => {
    expect(component.candidateId).toBe(5);
  });

  it('should render the onboarding preparation text', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Onboarding preparation');
  });

  const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
  const button = (label: string) => buttons().find((b) => b.textContent!.trim() === label)!;

  const stamp = { doneAt: '2026-12-01', doneBy: 'Priya Shah' };
  const checked = (type: 'Permanent' | 'Contract') => Object.fromEntries(preStartChecks(type).map((name) => [name, stamp]));

  it('should save each check as it is ticked', () => {
    const boxes = fixture.nativeElement.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    expect(boxes.length).toBe(preStartChecks('Permanent').length);
    boxes[0].click();
    expect(workflow.setChecks).toHaveBeenCalledOnceWith({ 'Right to work checked': true });
  });

  it('should ask for the contract checks for contract staff, and who did them', () => {
    workflow.candidate.update((c) => ({ ...c!, employmentType: 'Contract', checks: { 'Insurance certificate received': stamp } }));
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('IR35');
    expect(text).not.toContain('Employment contract signed');
    expect(text).toContain('Priya Shah');
  });

  it('should add them to People only once every check is done', () => {
    expect(button('Add to People').disabled).toBeTrue();
    workflow.candidate.update((c) => ({ ...c!, checks: checked('Permanent') }));
    fixture.detectChanges();
    button('Add to People').click();
    expect(workflow.hire).toHaveBeenCalledTimes(1);
  });

  it('should leave adding them to a recruiter or HR when a team lead is onboarding', () => {
    grantRole('Team Lead');
    fixture.detectChanges();
    expect(buttons().some((b) => b.textContent!.includes('Add to People'))).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('a recruiter or HR administrator adds Jane to People');
  });
});
