import { Department } from './employee';

/**
 * Agree on a 1–5 scale, the eNPS question on 0–10, or a free comment.
 * Comments are optional; the other kinds have to be answered.
 */
export const QUESTION_KINDS = ['scale', 'enps', 'text'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export type SurveyQuestion = { id: string; kind: QuestionKind; text: string };

export type SurveyStatus = 'Draft' | 'Open' | 'Closed';

/** Everyone, or one department. */
export type SurveyAudience = 'Everyone' | Department;

export type Survey = {
  id: number;
  title: string;
  description?: string;
  questions: SurveyQuestion[];
  audience: SurveyAudience;
  status: SurveyStatus;
  /** Open surveys close themselves after this day. */
  closesAt: string;
  createdBy: string;
  openedAt?: string;
  closedAt?: string;
  /** Worked out by the API for whoever asks. */
  responded?: boolean;
  responseCount?: number;
  /** How many people the survey is for. */
  eligible?: number;
};

/** One answer per question: a number for scale and eNPS, text for comments. */
export type SurveyAnswers = Record<string, number | string>;

/** Results never hold anyone's answers, only totals, and only for groups big enough to stay anonymous. */
export type QuestionResult = {
  id: string;
  kind: QuestionKind;
  text: string;
  answered: number;
  /** Scale: mean of 1–5, and the share answering 4 or 5. */
  average?: number;
  favourable?: number;
  /** Count per value: 1–5 for scale, 0–10 for eNPS. */
  distribution?: number[];
  /** eNPS: % promoters (9–10) less % detractors (0–6), with the three shares. */
  enps?: { score: number; promoters: number; passives: number; detractors: number };
};

export type GroupResult = { department: string; responses: number; enps?: number; favourable?: number };

export type SurveyResults = {
  surveyId: number;
  responses: number;
  eligible: number;
  /** Below the threshold nothing but the counts is shown. */
  hidden: boolean;
  questions: QuestionResult[];
  /** Only departments with enough responses to stay anonymous. */
  byDepartment: GroupResult[];
  /** How many departments were left out for having too few responses. */
  hiddenGroups: number;
  /** In no particular order, and only for HR. */
  comments: string[];
};

/** No group smaller than this is ever reported on. */
export const ANONYMITY_THRESHOLD = 3;
