import { SurveyQuestion } from 'src/app/infrastructure/types/survey';
import { PULSE_TEMPLATE, answersProblem, effectiveStatus, enps, inAudience, shuffled, surveyProblem, surveyResults } from './surveys';

const questions: SurveyQuestion[] = [
  { id: 'q1', kind: 'scale', text: 'I know what is expected of me.' },
  { id: 'enps', kind: 'enps', text: 'Recommend ACME?' },
  { id: 'comment', kind: 'text', text: 'Anything else?' },
];
const response = (q1: number, score: number, department?: string, comment?: string) =>
  ({ answers: { q1, enps: score, ...(comment ? { comment } : {}) }, ...(department ? { department } : {}) });

describe('surveys', () => {
  it('should treat an open survey past its closing day as closed', () => {
    expect(effectiveStatus({ status: 'Open', closesAt: '2026-12-10' }, '2026-12-10')).toBe('Open');
    expect(effectiveStatus({ status: 'Open', closesAt: '2026-12-10' }, '2026-12-11')).toBe('Closed');
    expect(effectiveStatus({ status: 'Draft', closesAt: '2026-01-01' }, '2026-12-11')).toBe('Draft');
  });

  it('should be for everyone or one department', () => {
    expect(inAudience({ audience: 'Everyone' }, undefined)).toBeTrue();
    expect(inAudience({ audience: 'Design' }, 'Design')).toBeTrue();
    expect(inAudience({ audience: 'Design' }, 'Engineering')).toBeFalse();
  });

  it('should check a survey', () => {
    const survey = { title: 'Pulse', questions: PULSE_TEMPLATE, audience: 'Everyone', closesAt: '2026-12-20' };
    expect(surveyProblem(survey)).toBeNull();
    expect(surveyProblem({ ...survey, title: '' })).toBe('Give the survey a title (up to 100 characters).');
    expect(surveyProblem({ ...survey, audience: 'Marketing' })).toBe('Choose who the survey is for.');
    expect(surveyProblem({ ...survey, closesAt: 'soon' })).toBe('Pick the day it closes.');
    expect(surveyProblem({ ...survey, questions: [] })).toBe('Add at least one question.');
    expect(surveyProblem({ ...survey, questions: [questions[0], { ...questions[1], id: 'q1' }] })).toBe('Each question needs its own id.');
    expect(surveyProblem({ ...survey, questions: [{ ...questions[0], kind: 'stars' }] })).toBe('Choose a kind for each question.');
    expect(surveyProblem({ ...survey, questions: [{ ...questions[0], text: ' ' }] })).toBe('Write each question (up to 200 characters).');
    expect(surveyProblem({ ...survey, questions: [questions[2]] })).toBe('Ask at least one question with a score.');
  });

  it('should require every score, in range, and let comments be skipped', () => {
    expect(answersProblem(questions, { q1: 4, enps: 9 })).toBeNull();
    expect(answersProblem(questions, { q1: 4, enps: 9, comment: 'Great' })).toBeNull();
    expect(answersProblem(questions, { q1: 4 })).toBe('Answer “Recommend ACME?”');
    expect(answersProblem(questions, { q1: 6, enps: 9 })).toBe('Answer “I know what is expected of me.”');
    expect(answersProblem(questions, { q1: 0, enps: 9 })).toBe('Answer “I know what is expected of me.”');
    expect(answersProblem(questions, { q1: 4, enps: 11 })).toBe('Answer “Recommend ACME?”');
    expect(answersProblem(questions, { q1: 4, enps: 9, extra: 1 })).toBe("Those answers don't match this survey.");
    expect(answersProblem(questions, { q1: 4, enps: 9, comment: 'x'.repeat(1001) })).toBe('Keep comments under 1000 characters.');
    expect(answersProblem(questions, null)).toBe('Answer the questions.');
  });

  it('should work out eNPS as promoters less detractors', () => {
    expect(enps([10, 9, 8, 7, 6, 0])).toEqual({ score: 0, promoters: 33, passives: 34, detractors: 33 });
    expect(enps([10, 10, 9, 8])!.score).toBe(75);
  });

  describe('results', () => {
    const many = [
      response(5, 10, 'Design', 'Love it'), response(4, 9, 'Design'), response(2, 3, 'Design', 'Too many meetings'),
      response(4, 8, 'Engineering'), response(1, 2, 'Delivery'),
    ];

    it('should total each question', () => {
      const results = surveyResults({ id: 1, questions }, many, 18, true);
      expect(results.responses).toBe(5);
      expect(results.eligible).toBe(18);
      expect(results.hidden).toBeFalse();
      const [scale, recommend, comment] = results.questions;
      expect(scale).toEqual(jasmine.objectContaining({ answered: 5, average: 3.2, favourable: 60, distribution: [1, 1, 0, 2, 1] }));
      expect(recommend.enps).toEqual({ score: 0, promoters: 40, passives: 20, detractors: 40 });
      expect(comment.answered).toBe(2);
    });

    it('should leave out any department with fewer than three answers', () => {
      const results = surveyResults({ id: 1, questions }, [...many, response(3, 7, 'Delivery')], 18, true);
      expect(results.byDepartment).toEqual([{ department: 'Design', responses: 3, enps: 33, favourable: 67 }]);
      expect(results.hiddenGroups).toBe(2);
    });

    it('should also leave out the next smallest department when the hidden answers could be worked out from the rest', () => {
      // One Delivery answer is hidden: whole survey less Design and Engineering would be exactly that answer.
      const engineering = [response(4, 8, 'Engineering'), response(4, 8, 'Engineering'), response(4, 8, 'Engineering'), response(4, 8, 'Engineering')];
      const design = many.slice(0, 3);
      const results = surveyResults({ id: 1, questions }, [...engineering, ...design, response(1, 2, 'Delivery')], 18, true);
      expect(results.byDepartment.map((g) => g.department)).toEqual(['Engineering']);
      expect(results.hiddenGroups).toBe(2);
    });

    it('should show every department when all are big enough', () => {
      const engineering = [response(4, 8, 'Engineering'), response(4, 8, 'Engineering'), response(4, 8, 'Engineering')];
      const results = surveyResults({ id: 1, questions }, [...engineering, ...many.slice(0, 3)], 18, true);
      expect(results.byDepartment.length).toBe(2);
      expect(results.hiddenGroups).toBe(0);
    });

    it('should show nothing but counts below three answers in all', () => {
      const results = surveyResults({ id: 1, questions }, many.slice(0, 2), 18, true);
      expect(results).toEqual(jasmine.objectContaining({ responses: 2, hidden: true, questions: [], byDepartment: [], comments: [] }));
    });

    it('should give comments only when asked, in the order the shuffle chooses', () => {
      expect(surveyResults({ id: 1, questions }, many, 18, false).comments).toEqual([]);
      expect(surveyResults({ id: 1, questions }, many, 18, true, (c) => [...c].reverse()).comments).toEqual(['Too many meetings', 'Love it']);
    });
  });

  it('should shuffle without losing anything', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out = shuffled([1, 2, 3, 4, 5, 6], random);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(out).not.toEqual([1, 2, 3, 4, 5, 6]);
  });
});
