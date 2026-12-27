import { COURSE_CATEGORIES, COURSE_FORMATS, Course, CourseCategory, CourseFormat } from 'src/app/infrastructure/types/course';

const text = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max;

/** What is wrong with a course as it would be saved, or null. Everyone's progress is worked out from its modules, so they have to be a list. */
export function courseProblem(course: Partial<Record<keyof Course, unknown>>): string | null {
  if (!text(course.title, 120)) return 'Enter a title (up to 120 characters).';
  if (!COURSE_CATEGORIES.includes(course.category as CourseCategory)) return 'Choose one of the categories.';
  if (!COURSE_FORMATS.includes(course.format as CourseFormat)) return 'Choose one of the formats.';
  const hours = course.durationHours;
  if (typeof hours !== 'number' || !(hours >= 0.25 && hours <= 200)) return 'Set a length between 15 minutes and 200 hours.';
  if (typeof course.description !== 'string' || course.description.length > 2000) return 'Keep the description under 2,000 characters.';
  if (typeof course.mandatory !== 'boolean') return 'Say whether the course is mandatory.';
  const modules = course.modules;
  if (!Array.isArray(modules) || modules.length > 100 || !modules.every((m) => text(m, 200))) {
    return 'List up to 100 modules, each with a name of up to 200 characters.';
  }
  return null;
}
