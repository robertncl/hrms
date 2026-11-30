import { Employee } from '../infrastructure/types/employee';
import { Journey, JourneyTask } from '../infrastructure/types/journey';
import { toIsoDate } from '../shared/functions/dates';
import { tasksFor } from '../shared/functions/journeys';

export type JourneyData = {
    journeys: Journey[];
    'journey-tasks': JourneyTask[];
};

const HR = 'Alex Morgan';

/**
 * Charlotte is six weeks into onboarding, with her mandatory training overdue
 * and her 90-day review ahead. Harper finished hers. Elijah Schmidt leaves in
 * just over two weeks, so his handover is due soon.
 */
export function createJourneyData(employees: Employee[], today = new Date()): JourneyData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const todayIso = iso(0);
    const name = (id?: number) => {
        const person = employees.find(e => e.id === id);
        return person ? `${person.firstName} ${person.lastName}` : HR;
    };
    const journeys: Journey[] = [];
    const tasks: JourneyTask[] = [];

    const start = (employeeId: number, kind: Journey['kind'], date: string, isDone: (task: Omit<JourneyTask, 'id'>) => boolean) => {
        const person = employees.find(e => e.id === employeeId);
        if (!person) return;
        const journey: Journey = { id: journeys.length + 1, employeeId, kind, date, status: 'Active', startedBy: HR, startedAt: iso(-60) };
        journeys.push(journey);
        for (const task of tasksFor(journey)) {
            const done = isDone(task);
            const doer = task.owner === 'Employee' ? name(employeeId) : task.owner === 'Manager' ? name(person.managerId ?? undefined) : HR;
            tasks.push({ id: tasks.length + 1, ...task, ...(done ? { doneAt: task.dueDate < todayIso ? task.dueDate : todayIso, doneBy: doer } : {}) });
        }
        if (tasks.filter(t => t.journeyId === journey.id).every(t => t.doneAt)) journey.status = 'Completed';
    };

    const charlotte = employees.find(e => e.id === 15);
    if (charlotte?.startDate) {
        start(15, 'Onboarding', charlotte.startDate, t => t.dueDate < todayIso && t.title !== 'Finish mandatory training');
    }
    const harper = employees.find(e => e.id === 13);
    if (harper?.startDate) {
        start(13, 'Onboarding', harper.startDate, () => true);
    }
    start(12, 'Offboarding', iso(16), t => t.dueDate < todayIso);

    return { journeys, 'journey-tasks': tasks };
}
