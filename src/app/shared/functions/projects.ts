import { Project } from 'src/app/infrastructure/types/project';

const isIdList = (value: unknown, known: { id: number }[]): value is number[] =>
  Array.isArray(value) && new Set(value).size === value.length && value.every((id) => known.some((row) => row.id === id));

/** What is wrong with a project as it would be saved, or null. Its people and sub-projects have to exist. */
export function projectProblem(
  project: Partial<Record<keyof Project, unknown>>,
  people: { id: number }[],
  projects: { id: number }[],
): string | null {
  if (typeof project.name !== 'string' || !project.name.trim() || project.name.length > 120) return 'Enter a name (up to 120 characters).';
  const description = project.description ?? '';
  if (typeof description !== 'string' || description.length > 2000) return 'Keep the description under 2,000 characters.';
  const image = project.image ?? '';
  // Only the app's own pictures: an address elsewhere would tell its owner who opens Projects.
  if (typeof image !== 'string' || image.length > 300 || (image && !image.startsWith('assets/'))) return "That picture can't be used.";
  if (!isIdList(project.employees, people)) return 'Choose people who are in People, each once.';
  if (!isIdList(project.subProjectIds, projects.filter((p) => p.id !== project.id))) return 'Choose sub-projects that exist, each once.';
  return null;
}
