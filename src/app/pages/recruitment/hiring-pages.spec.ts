import { TestBed } from '@angular/core/testing';
import { Type } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { DemoRole } from 'src/app/demo/demo-data';
import { CandidateService } from 'src/app/services/candidate.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { HiringService } from 'src/app/services/hiring.service';
import { JourneyService } from 'src/app/services/journey.service';
import { addMonths, daysFromToday } from 'src/app/shared/functions/dates';
import { buildDecisionQueue } from 'src/app/pages/home/decision-queue';
import { Employee } from 'src/app/infrastructure/types/employee';
import { Candidate } from 'src/app/infrastructure/types/candidate';
import { createMockHiring } from 'src/testing/candidate-workflow.mock';
import { grantRole } from 'src/testing/roles';
import { ContractCardComponent } from 'src/app/pages/employees/components/contract-card.component';
import { AddCandidateComponent } from './add-candidate.component';
import { ContractsComponent } from './contracts.component';
import { JobsComponent } from './jobs.component';

describe('Hiring pages', () => {
  const people = [{ id: 1, firstName: 'Olivia', lastName: 'Bennett' }, { id: 10, firstName: 'Mason', lastName: 'Tanaka', jobTitle: 'QA Engineer', location: 'London' }];
  const job = { id: 4, title: 'Test Engineer', position: 'QA', level: 'Senior', department: 'Quality', location: 'Remote', employmentType: 'Contract', openings: 2, hiringManagerId: 1, status: 'Open', candidateCount: 3, hiredCount: 1 };
  const contract = (id: number, startDate: string, endDate: string) =>
    ({ id, employeeId: 10, startDate, endDate, engagement: 'Own company', company: 'Tanaka Ltd', noticeWeeks: 2, rate: 365, rateUnit: 'Day', currency: 'GBP' });
  let hiring: ReturnType<typeof createMockHiring>;
  let journeys: { getJourneys: jasmine.Spy; startJourney: jasmine.Spy };
  let addCandidate: jasmine.Spy;

  async function render<T>(component: Type<T>, role: DemoRole = 'HR Administrator') {
    await TestBed.configureTestingModule({
      imports: [component],
      providers: [
        provideRouter([]),
        { provide: HiringService, useValue: hiring },
        { provide: EmployeeService, useValue: { getEmployees: () => of(people) } },
        { provide: JourneyService, useValue: journeys },
        { provide: CandidateService, useValue: { addCandidate } },
      ],
    }).compileComponents();
    grantRole(role);
    const fixture = TestBed.createComponent(component);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const click = async (label: string) => {
      (Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === label) as HTMLButtonElement).click();
      await settle();
    };
    return { fixture, el, click, settle, component: fixture.componentInstance };
  }

  beforeEach(() => {
    hiring = createMockHiring();
    hiring.getJobs.and.returnValue(of([job, { ...job, id: 5, title: 'Old job', status: 'Filled' }]));
    hiring.getContracts.and.returnValue(of([contract(1, daysFromToday(-400), daysFromToday(-36)), contract(2, daysFromToday(-35), daysFromToday(24))]));
    journeys = { getJourneys: jasmine.createSpy().and.returnValue(of([])), startJourney: jasmine.createSpy().and.returnValue(of({})) };
    addCandidate = jasmine.createSpy().and.returnValue(of({ id: 77 }));
  });

  it('should list what is being hired for, with a link to its candidates', async () => {
    const { el, click } = await render(JobsComponent);
    expect(el.querySelector('.page-header p')!.textContent).toBe('1 open job, 1 person to hire.');
    expect(el.querySelectorAll('.job-row').length).toBe(1);
    expect(el.querySelector('.job-row a')!.getAttribute('href')).toBe('/recruitment/candidates?job=4');
    await click('Filled and closed');
    expect(el.querySelector('.job-row strong')!.textContent).toBe('Old job');
  });

  it('should add a job once it is complete', async () => {
    const { el, click, component } = await render(JobsComponent);
    await click('Add job');
    component.save();
    expect(component.problem()).toContain('title');
    component.patch({ title: 'Designer', employmentType: 'Contract', hiringManagerId: 1 });
    component.save();
    expect(hiring.addJob).toHaveBeenCalledWith(jasmine.objectContaining({ title: 'Designer', employmentType: 'Contract', openings: 1, status: 'Open' }));
    expect(el.querySelector('dialog')!.open).toBeFalse();
  });

  it('should add a candidate to an open job, at its level', async () => {
    const { el, component, fixture, settle } = await render(AddCandidateComponent, 'Recruiter');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentRef.setInput('job', '4');
    await settle();
    // Only open jobs take applications.
    expect(el.querySelectorAll('#c-job option').length).toBe(2);
    component.save();
    expect(addCandidate).not.toHaveBeenCalled();
    component.patch({ firstName: ' Ada ', lastName: 'Byron', email: 'ada@mail.demo' });
    component.save();
    expect(addCandidate).toHaveBeenCalledOnceWith({ firstName: 'Ada', lastName: 'Byron', email: 'ada@mail.demo', position: 'QA', level: 'Senior', jobId: 4 });
    expect(navigate).toHaveBeenCalledWith(['/recruitment/candidates', 77]);
  });

  it('should show each contractor once, with what is left and two ways on', async () => {
    const { el, component } = await render(ContractsComponent);
    expect(el.querySelectorAll('.contract-row').length).toBe(1);
    expect(el.textContent).toContain('24 days left');
    expect(el.textContent).toContain('£365 a day');
    expect(el.textContent).toContain('2 contracts');
    component.openExtend(component.rows()[0].last as never);
    const endDate = addMonths(daysFromToday(25), 3);
    expect(component.form().endDate).toBe(endDate);
    component.extend();
    expect(hiring.extendContract).toHaveBeenCalledOnceWith({ employeeId: 10, endDate, rate: 365, rateUnit: 'Day' });
  });

  it('should let a recruiter start offboarding but not extend', async () => {
    const { el, click } = await render(ContractsComponent, 'Recruiter');
    expect(Array.from(el.querySelectorAll('.row-actions button')).map((b) => b.textContent!.trim())).toEqual(['Start offboarding']);
    await click('Start offboarding');
    expect(journeys.startJourney).toHaveBeenCalledOnceWith({ employeeId: 10, kind: 'Offboarding', date: daysFromToday(24) });
  });

  it('should show every term on a profile, and no rate to people who may not see it', async () => {
    const terms = [contract(1, daysFromToday(-400), daysFromToday(-36)), contract(2, daysFromToday(-35), daysFromToday(24))];
    hiring.getContracts.and.returnValue(of(terms.map(({ rate: _, ...rest }) => rest)));
    const card = TestBed.configureTestingModule({ imports: [ContractCardComponent], providers: [provideRouter([]), { provide: HiringService, useValue: hiring }] }).createComponent(ContractCardComponent);
    card.componentRef.setInput('employeeId', 10);
    card.detectChanges();
    await card.whenStable();
    card.detectChanges();
    expect(hiring.getContracts).toHaveBeenCalledOnceWith(10);
    expect(card.nativeElement.textContent).toContain('Tanaka Ltd');
    expect(card.nativeElement.textContent).toContain('Earlier terms');
    expect(card.nativeElement.textContent).not.toContain('Rate');
  });

  describe('on Home', () => {
    const queue = (candidates: Partial<Candidate>[], employees: Partial<Employee>[] = [], canDecidePay = false, journeyList: unknown[] = []) =>
      buildDecisionQueue([], candidates as Candidate[], employees as Employee[], [], [], [], undefined, { journeys: journeyList as never, tasks: [] }, [], [], undefined,
        { canApprove: false, canHire: true, canAssign: false, canDecidePay }).map((item) => item.what);
    const approved = { id: 1, firstName: 'Ada', lastName: 'Byron', position: 'QA', level: 'Lead', status: 'Approved', offerAccepted: false };

    it('should ask each side for its own step of an offer', () => {
      expect(queue([approved])).toEqual(['Offer to write']);
      expect(queue([{ ...approved, offerStatus: 'Awaiting approval' }])).toEqual([]);
      expect(queue([{ ...approved, offerStatus: 'Awaiting approval' }], [], true)).toEqual(['Offer to approve']);
      expect(queue([{ ...approved, offerStatus: 'Sent', offerExpiresAt: daysFromToday(5) }])).toEqual([]);
      expect(queue([{ ...approved, offerStatus: 'Sent', offerExpiresAt: daysFromToday(1) }])).toEqual(['Offer needs an answer']);
    });

    it('should flag contracts about to end until someone deals with them', () => {
      const mason = { id: 10, firstName: 'Mason', lastName: 'Tanaka', contractEndsAt: daysFromToday(24) };
      expect(queue([], [mason])).toEqual(['Contract ending']);
      expect(queue([], [{ ...mason, contractEndsAt: daysFromToday(31) }])).toEqual([]);
      expect(queue([], [mason], false, [{ id: 1, employeeId: 10, kind: 'Offboarding', status: 'Active', date: daysFromToday(24) }])).toEqual([]);
    });
  });
});
