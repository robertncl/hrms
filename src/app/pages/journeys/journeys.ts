import { Employee } from 'src/app/infrastructure/types/employee';
import { JourneyTask } from 'src/app/infrastructure/types/journey';
import { reportingLine } from 'src/app/shared/functions/org';

/** Who is looking: whether they run journeys, and their own People record. */
export type JourneyViewer = { runsJourneys: boolean; employeeId?: number };

/** Mirrors the API: HR's tasks for whoever runs journeys, a manager's for anyone above the person, theirs for them. */
export function canDoTask(task: Pick<JourneyTask, 'owner' | 'employeeId'>, viewer: JourneyViewer, employees: Pick<Employee, 'id' | 'managerId'>[]): boolean {
  if (viewer.runsJourneys) return true;
  if (viewer.employeeId === undefined) return false;
  if (task.owner === 'Employee') return task.employeeId === viewer.employeeId;
  if (task.owner === 'Manager') return reportingLine(employees, viewer.employeeId).has(task.employeeId);
  return false;
}

/** Who does a task, from the viewer's side: "HR", "Manager", "You" or the person's first name. */
export function ownerLabel(task: Pick<JourneyTask, 'owner' | 'employeeId'>, firstName: string, viewerId?: number): string {
  if (task.owner === 'HR') return 'HR';
  if (task.owner === 'Employee') return task.employeeId === viewerId ? 'You' : firstName;
  return 'Manager';
}
