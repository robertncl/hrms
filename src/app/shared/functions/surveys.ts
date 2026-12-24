import {
  ANONYMITY_THRESHOLD,
  GroupResult,
  QUESTION_KINDS,
  QuestionKind,
  QuestionResult,
  Survey,
  SurveyAnswers,
  SurveyQuestion,
  SurveyResults,
} from 'src/app/infrastructure/types/survey';
import { DEPARTMENTS } from 'src/app/infrastructure/types/employee';
import { isIsoDate } from './dates';

export const SCALE_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
const MAX_COMMENT = 1000;

/** A quarterly pulse: eight statements, the eNPS question and a comment. */
export const PULSE_TEMPLATE: SurveyQuestion[] = [
  { id: 'q1', kind: 'scale', text: 'I know what is expected of me at work.' },
  { id: 'q2', kind: 'scale', text: 'I have the tools and information to do my job well.' },
  { id: 'q3', kind: 'scale', text: 'My manager cares about me as a person.' },
  { id: 'q4', kind: 'scale', text: 'I get useful feedback on my work.' },
  { id: 'q5', kind: 'scale', text: 'I can see a future for myself at ACME.' },
  { id: 'q6', kind: 'scale', text: 'My workload is manageable.' },
  { id: 'q7', kind: 'scale', text: 'I feel able to speak up without fear.' },
  { id: 'q8', kind: 'scale', text: 'I would recommend my team to a friend.' },
  { id: 'enps', kind: 'enps', text: 'How likely are you to recommend ACME as a place to work?' },
  { id: 'comment', kind: 'text', text: 'What one thing would make ACME a better place to work?' },
];

/** Open surveys whose closing day has passed count as closed, whether or not anyone pressed Close. */
export function effectiveStatus(survey: Pick<Survey, 'status' | 'closesAt'>, today: string): Survey['status'] {
  return survey.status === 'Open' && survey.closesAt < today ? 'Closed' : survey.status;
}

export function inAudience(survey: Pick<Survey, 'audience'>, department: string | undefined): boolean {
  return survey.audience === 'Everyone' || survey.audience === department;
}

/** Why a survey can't be saved, or null. */
export function surveyProblem(survey: Partial<Record<keyof Survey, unknown>>): string | null {
  if (typeof survey.title !== 'string' || !survey.title.trim() || survey.title.length > 100) return 'Give the survey a title (up to 100 characters).';
  if (survey.description !== undefined && (typeof survey.description !== 'string' || survey.description.length > 1000)) {
    return 'Keep the description under 1000 characters.';
  }
  if (survey.audience !== 'Everyone' && !DEPARTMENTS.includes(survey.audience as never)) return 'Choose who the survey is for.';
  if (!isIsoDate(survey.closesAt)) return 'Pick the day it closes.';
  const questions = survey.questions;
  if (!Array.isArray(questions) || !questions.length) return 'Add at least one question.';
  if (questions.length > 30) return 'Keep it to 30 questions or fewer.';
  const ids = new Set<string>();
  for (const q of questions as Partial<SurveyQuestion>[]) {
    if (typeof q?.id !== 'string' || !/^[a-z0-9-]{1,20}$/.test(q.id) || ids.has(q.id)) return 'Each question needs its own id.';
    ids.add(q.id);
    if (!QUESTION_KINDS.includes(q.kind as QuestionKind)) return 'Choose a kind for each question.';
    if (typeof q.text !== 'string' || !q.text.trim() || q.text.length > 200) return 'Write each question (up to 200 characters).';
  }
  if (!questions.some((q: SurveyQuestion) => q.kind !== 'text')) return 'Ask at least one question with a score.';
  return null;
}

/** Why a set of answers can't be accepted, or null. Scores are required; comments are not. */
export function answersProblem(questions: SurveyQuestion[], answers: unknown): string | null {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return 'Answer the questions.';
  const given = answers as Record<string, unknown>;
  const known = new Set(questions.map((q) => q.id));
  if (Object.keys(given).some((id) => !known.has(id))) return "Those answers don't match this survey.";
  for (const q of questions) {
    const value = given[q.id];
    if (q.kind === 'text') {
      if (value !== undefined && (typeof value !== 'string' || value.length > MAX_COMMENT)) return `Keep comments under ${MAX_COMMENT} characters.`;
      continue;
    }
    const max = q.kind === 'scale' ? 5 : 10;
    const min = q.kind === 'scale' ? 1 : 0;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return `Answer “${q.text}”`;
  }
  return null;
}

/** eNPS from 0–10 answers: % promoters (9–10) less % detractors (0–6). */
export function enps(scores: number[]): QuestionResult['enps'] {
  const n = scores.length || 1;
  const promoterCount = scores.filter((s) => s >= 9).length;
  const detractorCount = scores.filter((s) => s <= 6).length;
  const promoters = Math.round((promoterCount / n) * 100);
  const detractors = Math.round((detractorCount / n) * 100);
  // The score comes from the exact counts: subtracting two rounded shares can be off by one.
  return { score: Math.round(((promoterCount - detractorCount) / n) * 100), promoters, passives: 100 - promoters - detractors, detractors };
}

type StoredResponse = { answers: SurveyAnswers; department?: string };

function questionResult(q: SurveyQuestion, responses: StoredResponse[]): QuestionResult {
  const values = responses.map((r) => r.answers[q.id]);
  if (q.kind === 'text') {
    return { id: q.id, kind: q.kind, text: q.text, answered: values.filter((v) => typeof v === 'string' && v.trim()).length };
  }
  const scores = values.filter((v): v is number => typeof v === 'number');
  const base = { id: q.id, kind: q.kind, text: q.text, answered: scores.length };
  if (q.kind === 'enps') {
    return { ...base, enps: enps(scores), distribution: Array.from({ length: 11 }, (_, i) => scores.filter((s) => s === i).length) };
  }
  const average = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 0;
  const favourable = scores.length ? Math.round((scores.filter((s) => s >= 4).length / scores.length) * 100) : 0;
  return { ...base, average, favourable, distribution: [1, 2, 3, 4, 5].map((v) => scores.filter((s) => s === v).length) };
}

/** Share of favourable answers (4–5) across every scale question. */
function overallFavourable(questions: SurveyQuestion[], responses: StoredResponse[]): number | undefined {
  const scale = questions.filter((q) => q.kind === 'scale');
  const scores = responses.flatMap((r) => scale.map((q) => r.answers[q.id]).filter((v): v is number => typeof v === 'number'));
  return scores.length ? Math.round((scores.filter((s) => s >= 4).length / scores.length) * 100) : undefined;
}

/**
 * The groups too small to report on. When those together still hold fewer
 * answers than the threshold, the next smallest is left out as well:
 * otherwise taking the departments shown away from the whole survey's totals
 * gives back what the hidden one or two people said.
 */
function groupsToHide(groups: Map<string, StoredResponse[]>): Set<string> {
  const smallestFirst = [...groups].sort(([a, x], [b, y]) => x.length - y.length || a.localeCompare(b));
  const hide = new Set<string>();
  let answers = 0;
  for (const [name, group] of smallestFirst) {
    if (group.length >= ANONYMITY_THRESHOLD && (answers === 0 || answers >= ANONYMITY_THRESHOLD)) break;
    hide.add(name);
    answers += group.length;
  }
  return hide;
}

/**
 * Totals for a survey. Nothing is reported for any group under the anonymity
 * threshold; comments come back shuffled, and only when `withComments`.
 */
export function surveyResults(
  survey: Pick<Survey, 'id' | 'questions'>,
  responses: StoredResponse[],
  eligible: number,
  withComments: boolean,
  shuffle: <T>(items: T[]) => T[] = (items) => items,
): SurveyResults {
  const hidden = responses.length < ANONYMITY_THRESHOLD;
  const enpsQuestion = survey.questions.find((q) => q.kind === 'enps');
  const groups = new Map<string, StoredResponse[]>();
  for (const r of responses) groups.set(r.department ?? 'No department', [...(groups.get(r.department ?? 'No department') ?? []), r]);
  const byDepartment: GroupResult[] = [];
  const leftOut = groupsToHide(groups);
  for (const [department, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    if (leftOut.has(department)) continue;
    const scores = enpsQuestion ? group.map((r) => r.answers[enpsQuestion.id]).filter((v): v is number => typeof v === 'number') : [];
    byDepartment.push({
      department,
      responses: group.length,
      ...(enpsQuestion ? { enps: enps(scores)!.score } : {}),
      ...(overallFavourable(survey.questions, group) !== undefined ? { favourable: overallFavourable(survey.questions, group) } : {}),
    });
  }
  const commentIds = survey.questions.filter((q) => q.kind === 'text').map((q) => q.id);
  const comments = withComments && !hidden
    ? shuffle(responses.flatMap((r) => commentIds.map((id) => r.answers[id])).filter((c): c is string => typeof c === 'string' && !!c.trim()))
    : [];
  return {
    surveyId: survey.id,
    responses: responses.length,
    eligible,
    hidden,
    questions: hidden ? [] : survey.questions.map((q) => questionResult(q, responses)),
    byDepartment: hidden ? [] : byDepartment,
    hiddenGroups: hidden ? groups.size : leftOut.size,
    comments,
  };
}

/** Fisher–Yates, so comments don't come back in the order they were given. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
