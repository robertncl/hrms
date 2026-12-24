import { EnvironmentProviders, Provider, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Candidate } from 'src/app/infrastructure/types/candidate';
import { CompensationService } from 'src/app/services/compensation.service';
import { HiringService } from 'src/app/services/hiring.service';
import { CandidateWorkflow } from 'src/app/pages/recruitment/candidate-workflow';
import { EmployeeService } from 'src/app/services/employee.service';

export const mockCandidate: Candidate = {
  id: 2,
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane.doe@example.com',
  position: 'Developer',
  level: 'Senior',
  status: 'CV evaluation',
  offerAccepted: false,
};

export function createMockWorkflow(candidate: Candidate = mockCandidate) {
  return {
    candidate: signal<Candidate | null>(candidate),
    saving: signal(false),
    error: signal(''),
    save: jasmine.createSpy('save'),
    setChecks: jasmine.createSpy('setChecks'),
    hire: jasmine.createSpy('hire'),
    reload: jasmine.createSpy('reload'),
    update: jasmine.createSpy('update').and.callFake((changes: Partial<Candidate>) => of({ ...candidate, ...changes })),
  };
}

/** An API with nothing offered yet; each spec overrides what it needs. */
export function createMockHiring() {
  return {
    getJobs: jasmine.createSpy('getJobs').and.returnValue(of([])),
    addJob: jasmine.createSpy('addJob').and.returnValue(of({ id: 9 })),
    updateJob: jasmine.createSpy('updateJob').and.returnValue(of({})),
    getOffers: jasmine.createSpy('getOffers').and.returnValue(of([])),
    writeOffer: jasmine.createSpy('writeOffer').and.returnValue(of({ id: 5 })),
    editOffer: jasmine.createSpy('editOffer').and.returnValue(of({ id: 5 })),
    moveOffer: jasmine.createSpy('moveOffer').and.returnValue(of({ id: 5 })),
    getContracts: jasmine.createSpy('getContracts').and.returnValue(of([])),
    extendContract: jasmine.createSpy('extendContract').and.returnValue(of({})),
  };
}

/** Providers a recruitment stage component needs when rendered on its own. */
export function provideStageTesting(workflow = createMockWorkflow(), hiring = createMockHiring()): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),
    { provide: CandidateWorkflow, useValue: workflow },
    { provide: HiringService, useValue: hiring },
    { provide: CompensationService, useValue: { getPayBands: () => of([{ id: 1, position: 'Developer', level: 'Senior', currency: 'GBP', min: 70_000, max: 95_000 }]) } },
    {
      provide: EmployeeService,
      useValue: {
        getEmployees: () => of([]),
        createEmployee: jasmine.createSpy('createEmployee').and.returnValue(of({ id: 99 })),
      },
    },
  ];
}
