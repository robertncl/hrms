import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { Offer } from 'src/app/infrastructure/types/hiring';
import { daysFromToday } from 'src/app/shared/functions/dates';
import { EmployeeService } from 'src/app/services/employee.service';
import { createMockHiring, createMockWorkflow, mockCandidate, provideStageTesting } from 'src/testing/candidate-workflow.mock';
import { grantRole } from 'src/testing/roles';
import { DemoRole } from 'src/app/demo/demo-data';
import { OfferStageComponent } from './offer-stage.component';

describe('OfferStageComponent', () => {
  let fixture: ComponentFixture<OfferStageComponent>;
  let workflow: ReturnType<typeof createMockWorkflow>;
  let hiring: ReturnType<typeof createMockHiring>;
  const job = { id: 3, title: 'Lead Dev', employmentType: 'Contract', department: 'Engineering', location: 'Berlin', hiringManagerId: 1 };
  const offer = (changes: Partial<Offer> = {}): Offer => ({
    id: 5, candidateId: 2, candidateName: 'Jane Doe', status: 'Draft', employmentType: 'Permanent', title: 'Senior Engineer', department: 'Engineering',
    location: 'London', managerId: 1, startDate: daysFromToday(30), currency: 'GBP', baseSalary: 99_000, probationMonths: 3, noticeWeeks: 4, expiresAt: daysFromToday(7),
    createdBy: 'Olivia Bennett', ...changes,
  });

  async function render(role: DemoRole, offers: Offer[] = [], jobId?: number) {
    workflow = createMockWorkflow({ ...mockCandidate, status: 'Approved', ...(jobId ? { jobId } : {}) });
    hiring = createMockHiring();
    hiring.getOffers.and.returnValue(of(offers));
    hiring.getJobs.and.returnValue(of([job]));
    await TestBed.configureTestingModule({ imports: [OfferStageComponent], providers: provideStageTesting(workflow, hiring) })
      .overrideProvider(EmployeeService, { useValue: { getEmployees: () => of([{ id: 1, firstName: 'Olivia', lastName: 'Bennett' }]) } })
      .compileComponents();
    grantRole(role);
    fixture = TestBed.createComponent(OfferStageComponent);
    await settle();
  }
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const labels = () => Array.from(el().querySelectorAll('.stage-actions button')).map((b) => b.textContent!.trim());
  const click = async (label: string) => {
    (Array.from(el().querySelectorAll('button')).find((b) => b.textContent!.trim() === label) as HTMLButtonElement).click();
    await settle();
  };

  it("should start a contract offer from the candidate's job", async () => {
    await render('Recruiter', [], 3);
    const draft = fixture.componentInstance.draft()!;
    expect(draft).toEqual(jasmine.objectContaining({ employmentType: 'Contract', title: 'Lead Dev', managerId: 1, currency: 'EUR', rateUnit: 'Day', engagement: 'Agency' }));
    expect(el().querySelector('#o-salary')).toBeNull();
    await click('Send for approval');
    expect(el().querySelector('[role="alert"]')!.textContent).toContain('Enter a rate');
    expect(hiring.writeOffer).not.toHaveBeenCalled();

    fixture.componentInstance.patch({ rate: 500, company: 'Northlight' });
    await click('Send for approval');
    expect(hiring.writeOffer).toHaveBeenCalledWith(2, jasmine.objectContaining({ rate: 500, company: 'Northlight' }));
    expect(hiring.moveOffer).toHaveBeenCalledWith(5, 'submit');
    expect(workflow.reload).toHaveBeenCalled();
  });

  it('should suggest the middle of the pay band for a permanent offer, and bring terms in on a switch', async () => {
    await render('Recruiter');
    expect(fixture.componentInstance.draft()!.baseSalary).toBe(82_500);
    expect(el().textContent).toContain('Within the £70,000 to £95,000 band');
    fixture.componentInstance.patch({ employmentType: 'Contract' });
    await settle();
    expect(el().querySelector('#o-rate')).toBeTruthy();
    expect(fixture.componentInstance.draft()!.endDate).toBeTruthy();
  });

  it('should let only HR decide, with how the pay compares', async () => {
    await render('Team Lead', [offer({ status: 'Awaiting approval' })]);
    expect(labels()).toEqual(['Withdraw offer']);
    grantRole('HR Administrator');
    await settle();
    expect(labels()).toEqual(['Withdraw offer', 'Return with a reason', 'Approve']);
    expect(el().textContent).toContain('£4,000 above');
    await click('Return with a reason');
    expect((el().querySelector('.btn-primary') as HTMLButtonElement).disabled).toBeTrue();
    fixture.componentInstance.reason.set('Too high');
    await settle();
    await click('Return to draft');
    expect(hiring.moveOffer).toHaveBeenCalledWith(5, 'return', 'Too high');
  });

  it('should send, then record the answer', async () => {
    await render('Recruiter', [offer({ status: 'Approved' })]);
    expect(el().querySelector('.letter')!.textContent).toContain('Dear Jane');
    await click('Mark as sent');
    expect(hiring.moveOffer).toHaveBeenCalledWith(5, 'send', undefined);
    hiring.getOffers.and.returnValue(of([offer({ status: 'Sent' })]));
    fixture.componentInstance.data.reload();
    await settle();
    await click('Offer accepted');
    expect(hiring.moveOffer).toHaveBeenCalledWith(5, 'accept', undefined);
  });

  it('should offer another try after a refusal, on fresh dates', async () => {
    await render('Recruiter', [offer({ status: 'Declined', reason: 'Pay', expiresAt: daysFromToday(-3) })]);
    expect(labels()).toEqual(['Close application', 'Write a new offer']);
    await click('Write a new offer');
    expect(fixture.componentInstance.draft()).toEqual(jasmine.objectContaining({ baseSalary: 99_000, expiresAt: daysFromToday(7) }));
    await click('Save draft');
    expect(hiring.writeOffer).toHaveBeenCalled();
    expect(hiring.moveOffer).not.toHaveBeenCalled();
  });

  it('should say why the API refused', async () => {
    await render('Recruiter', [offer({ status: 'Approved' })]);
    hiring.moveOffer.and.returnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { message: "Pick a first day that hasn't passed." } })));
    await click('Mark as sent');
    expect(el().querySelector('[role="alert"]')!.textContent).toContain("hasn't passed");
  });
});
