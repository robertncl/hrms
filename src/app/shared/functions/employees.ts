import { DEPARTMENTS, Employee, LOCATIONS } from 'src/app/infrastructure/types/employee';
import { isIsoDate } from './dates';
import { managersOf } from './org';

const POSITIONS: Employee['position'][] = ['Developer', 'Designer', 'QA', 'Manager'];
const LEVELS: Employee['level'][] = ['Junior', 'Middle', 'Senior', 'Lead'];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
const PHONE = /^\+?[\d\s()-]{6,30}$/;

/** What is stored about a person. Anything else sent is dropped. */
export const EMPLOYEE_FIELDS: readonly (keyof Employee)[] = [
  'id', 'firstName', 'lastName', 'email', 'position', 'level', 'isAvailable', 'profilePicture',
  'department', 'jobTitle', 'startDate', 'location', 'managerId', 'phone', 'personalEmail',
];

type Draft = Partial<Record<keyof Employee, unknown>>;

const blank = (value: unknown) => value === undefined || value === null || value === '';
const text = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max;

/** What is wrong with one field, given everyone else, or null. */
function fieldProblem(field: keyof Employee, person: Draft, people: Pick<Employee, 'id' | 'managerId'>[]): string | null {
  const value = person[field];
  switch (field) {
    case 'firstName':
      return text(value, 80) ? null : 'Enter a first name (up to 80 characters).';
    case 'lastName':
      return text(value, 80) ? null : 'Enter a last name (up to 80 characters).';
    case 'email':
      return typeof value === 'string' && EMAIL.test(value) ? null : 'Enter a valid work email.';
    case 'position':
      return POSITIONS.includes(value as Employee['position']) ? null : 'Choose a role.';
    case 'level':
      return LEVELS.includes(value as Employee['level']) ? null : 'Choose a level.';
    case 'profilePicture':
      return blank(value) || text(value, 300) ? null : "That picture can't be used.";
    case 'department':
      return blank(value) || DEPARTMENTS.includes(value as (typeof DEPARTMENTS)[number]) ? null : 'Choose one of the departments.';
    case 'location':
      return blank(value) || LOCATIONS.includes(value as (typeof LOCATIONS)[number]) ? null : 'Choose one of the locations.';
    case 'jobTitle':
      return blank(value) || text(value, 80) ? null : 'Keep the job title under 80 characters.';
    case 'startDate':
      return blank(value) || isIsoDate(value) ? null : 'Pick a real start date.';
    case 'phone':
      return blank(value) || (typeof value === 'string' && PHONE.test(value)) ? null : 'Enter a phone number, like +44 20 7946 0123.';
    case 'personalEmail':
      return blank(value) || (typeof value === 'string' && EMAIL.test(value)) ? null : 'Enter a valid personal email.';
    case 'managerId': {
      if (blank(value)) return null;
      if (!people.some((p) => p.id === value)) return 'Choose a manager who is in People.';
      if (value === person.id) return "Someone can't report to themselves.";
      // A loop would leave everyone in it with no one above them, and each in charge of the others.
      return managersOf(people, value as number).includes(person.id as number)
        ? "Someone can't report to a person who reports to them." : null;
    }
    default:
      return null;
  }
}

/**
 * Why a person's record can't be saved, or null. With `before`, only what
 * changed is checked, so a record saved before a rule existed can still be
 * edited elsewhere.
 */
export function employeeProblem(person: Draft, people: Pick<Employee, 'id' | 'managerId'>[], before?: Draft): string | null {
  for (const field of EMPLOYEE_FIELDS) {
    if (before && before[field] === person[field]) continue;
    const problem = fieldProblem(field, person, people);
    if (problem) return problem;
  }
  return null;
}
