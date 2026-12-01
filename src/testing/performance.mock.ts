import { EnvironmentProviders, Provider, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Employee } from 'src/app/infrastructure/types/employee';
import { Goal, Review, ReviewCycle } from 'src/app/infrastructure/types/performance';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { PerformanceService } from 'src/app/services/performance.service';
import { toIsoDate } from 'src/app/shared/functions/dates';

const today = toIsoDate(new Date());
export const inDays = (days: number) => {
  const d = new Date(`${today}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
};

const person = (id: number, firstName: string, managerId?: number): Employee => ({
  id, firstName, lastName: 'Test', email: '', position: 'Developer', level: 'Senior', isAvailable: true, profilePicture: '',
  jobTitle: `${firstName}'s job`, ...(managerId ? { managerId } : {}),
});

/** Olivia (1) leads Liam (2) and Charlotte (3); Noah (4) is on another team. */
export const perfPeople = [person(1, 'Olivia'), person(2, 'Liam', 1), person(3, 'Charlotte', 1), person(4, 'Noah')];

export const perfCycles: ReviewCycle[] = [
  { id: 1, name: 'Mid-year', periodStart: inDays(-365), periodEnd: inDays(-183), selfReviewDue: inDays(-170), managerReviewDue: inDays(-160), status: 'Closed' },
  { id: 2, name: 'Year-end', periodStart: inDays(-182), periodEnd: inDays(10), selfReviewDue: inDays(5), managerReviewDue: inDays(20), status: 'Open' },
];

const part = (rating: 1 | 2 | 3 | 4 | 5, author: string) =>
  ({ rating, highlights: `${author} says it went well.`, growth: `${author} says grow.`, submittedAt: inDays(-3), author });

export function perfReviews(): Review[] {
  return [
    { id: 1, cycleId: 1, employeeId: 2, reviewerId: 1, self: part(3, 'Liam Test'), manager: part(4, 'Olivia Test'), acknowledgedAt: inDays(-150), stage: 'Acknowledged' },
    { id: 2, cycleId: 2, employeeId: 2, reviewerId: 1, self: part(4, 'Liam Test'), stage: 'Manager review' },
    { id: 3, cycleId: 2, employeeId: 3, reviewerId: 1, stage: 'Self review' },
    { id: 4, cycleId: 2, employeeId: 4, stage: 'Shared', self: part(3, 'Noah Test'), manager: part(5, 'Alex Morgan') },
    { id: 5, cycleId: 2, employeeId: 1, stage: 'Self review' },
  ];
}

export function perfGoals(): Goal[] {
  return [
    { id: 1, employeeId: 2, title: 'Lead payroll', dueDate: inDays(30), progress: 70, status: 'On track' },
    { id: 2, employeeId: 2, title: 'Mentor', dueDate: inDays(-2), progress: 40, status: 'At risk', description: 'Weekly pairing.' },
    { id: 3, employeeId: 3, title: 'Onboarding project', dueDate: inDays(20), progress: 100, status: 'Done' },
  ];
}

export function createPerformanceMocks() {
  const reviews = perfReviews();
  const goals = perfGoals();
  return {
    reviews,
    goals,
    service: {
      getGoals: jasmine.createSpy('getGoals').and.callFake((id?: number) => of(id === undefined ? goals : goals.filter((g) => g.employeeId === id))),
      addGoal: jasmine.createSpy('addGoal').and.returnValue(of({})),
      updateGoal: jasmine.createSpy('updateGoal').and.returnValue(of({})),
      deleteGoal: jasmine.createSpy('deleteGoal').and.returnValue(of({})),
      getCycles: jasmine.createSpy('getCycles').and.returnValue(of(perfCycles)),
      startCycle: jasmine.createSpy('startCycle').and.returnValue(of({})),
      closeCycle: jasmine.createSpy('closeCycle').and.returnValue(of({})),
      getReviews: jasmine.createSpy('getReviews').and.returnValue(of(reviews)),
      getReview: jasmine.createSpy('getReview').and.callFake((id: number) => of(reviews.find((r) => r.id === id))),
      saveSelf: jasmine.createSpy('saveSelf').and.returnValue(of({})),
      saveManager: jasmine.createSpy('saveManager').and.returnValue(of({})),
      acknowledge: jasmine.createSpy('acknowledge').and.returnValue(of({})),
    },
    currentUser: signal<User | null>(null),
  };
}

export type PerformanceMocks = ReturnType<typeof createPerformanceMocks>;

export function providePerformanceTesting(mocks: PerformanceMocks): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),
    { provide: PerformanceService, useValue: mocks.service },
    { provide: EmployeeService, useValue: { getEmployees: () => of(perfPeople) } },
    { provide: AuthService, useValue: { currentUser: mocks.currentUser } },
  ];
}

