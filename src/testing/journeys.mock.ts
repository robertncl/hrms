import { EnvironmentProviders, Provider, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Employee } from 'src/app/infrastructure/types/employee';
import { Journey, JourneyTask } from 'src/app/infrastructure/types/journey';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { JourneyService } from 'src/app/services/journey.service';
import { offsetDate } from 'src/app/shared/functions/journeys';
import { toIsoDate } from 'src/app/shared/functions/dates';

export const inDays = (days: number) => offsetDate(toIsoDate(new Date()), days);

const person = (id: number, firstName: string, managerId?: number): Employee => ({
  id, firstName, lastName: 'Test', email: '', position: 'Developer', level: 'Senior', isAvailable: true, profilePicture: '',
  ...(managerId ? { managerId } : {}),
});

/** Olivia (1) leads Charlotte (2) and Elijah (3); Mason (4) is on another team. */
export const journeyPeople = [person(1, 'Olivia'), person(2, 'Charlotte', 1), person(3, 'Elijah', 1), person(4, 'Mason')];

export const journeyFixtures: Journey[] = [
  { id: 1, employeeId: 2, kind: 'Onboarding', date: inDays(-40), status: 'Active', startedBy: 'Alex Morgan' },
  { id: 2, employeeId: 3, kind: 'Offboarding', date: inDays(14), status: 'Active' },
  { id: 3, employeeId: 4, kind: 'Onboarding', date: inDays(-300), status: 'Completed' },
];

const task = (id: number, journeyId: number, employeeId: number, title: string, owner: JourneyTask['owner'], due: number, done = false): JourneyTask =>
  ({ id, journeyId, employeeId, title, owner, dueDate: inDays(due), ...(done ? { doneAt: inDays(due), doneBy: 'Someone' } : {}) });

export function journeyTaskFixtures(): JourneyTask[] {
  return [
    task(1, 1, 2, 'Send the contract', 'HR', -54, true),
    task(2, 1, 2, 'Plan the first week', 'Manager', -43, true),
    task(3, 1, 2, 'Finish mandatory training', 'Employee', -10),
    task(4, 1, 2, '90-day review', 'Manager', 50),
    task(5, 2, 3, 'Plan the handover', 'Manager', 2),
    task(6, 2, 3, 'Return laptop', 'Employee', 14),
    task(7, 2, 3, 'Revoke access', 'HR', 14),
    task(8, 3, 4, 'Welcome session', 'HR', -300, true),
  ];
}

export function createJourneyMocks() {
  const tasks = journeyTaskFixtures();
  return {
    tasks,
    service: {
      getJourneys: jasmine.createSpy('getJourneys').and.callFake((id?: number) =>
        of(id === undefined ? journeyFixtures : journeyFixtures.filter((j) => j.employeeId === id))),
      getJourney: jasmine.createSpy('getJourney').and.callFake((id: number) => of(journeyFixtures.find((j) => j.id === id))),
      startJourney: jasmine.createSpy('startJourney').and.returnValue(of({})),
      cancelJourney: jasmine.createSpy('cancelJourney').and.returnValue(of({})),
      getTasks: jasmine.createSpy('getTasks').and.callFake((q: { journeyId?: number; employeeId?: number } = {}) =>
        of(tasks.filter((t) => (q.journeyId === undefined || t.journeyId === q.journeyId) && (q.employeeId === undefined || t.employeeId === q.employeeId)))),
      setDone: jasmine.createSpy('setDone').and.returnValue(of({})),
      addTask: jasmine.createSpy('addTask').and.returnValue(of({})),
    },
    currentUser: signal<User | null>(null),
  };
}

export type JourneyMocks = ReturnType<typeof createJourneyMocks>;

export function provideJourneyTesting(mocks: JourneyMocks): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),
    { provide: JourneyService, useValue: mocks.service },
    { provide: EmployeeService, useValue: { getEmployees: () => of(journeyPeople) } },
    { provide: AuthService, useValue: { currentUser: mocks.currentUser } },
  ];
}
