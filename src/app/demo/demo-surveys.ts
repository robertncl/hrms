import { Employee } from '../infrastructure/types/employee';
import { Survey, SurveyAnswers } from '../infrastructure/types/survey';
import { toIsoDate } from '../shared/functions/dates';
import { PULSE_TEMPLATE } from '../shared/functions/surveys';

/**
 * A survey as stored: who has responded (sorted, so the list says nothing
 * about the order people answered in) but none of the derived counts.
 */
export type StoredSurvey = Omit<Survey, 'responded' | 'responseCount' | 'eligible'> & { respondents: number[] };

/** One set of answers, deliberately without who gave them or when. */
export type StoredResponse = { id: number; surveyId: number; answers: SurveyAnswers; department?: string };

export type SurveyData = { surveys: StoredSurvey[]; 'survey-responses': StoredResponse[] };

const HR = 'Alex Morgan';

const COMMENTS = [
    'Fewer meetings on Fridays would help a lot.',
    'Clearer priorities when plans change.',
    'More time for learning, not just courses on paper.',
    'The new release process is a big improvement.',
    'Better laptops for the design team.',
    'Keep the team lunches going.',
];

/** A small seeded generator, so the demo's answers are the same every time. */
function generator(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648;
    };
}

function answersFor(personId: number, survey: number, mood: number, random: () => number): SurveyAnswers {
    const answers: SurveyAnswers = {};
    for (const q of PULSE_TEMPLATE) {
        if (q.kind === 'scale') answers[q.id] = Math.max(1, Math.min(5, Math.round(3.4 + mood + (random() - 0.5) * 2.2)));
        if (q.kind === 'enps') answers[q.id] = Math.max(0, Math.min(10, Math.round(7.2 + mood * 2 + (random() - 0.5) * 4)));
        if (q.kind === 'text' && (personId + survey) % 3 === 0) answers[q.id] = COMMENTS[(personId + survey) % COMMENTS.length];
    }
    return answers;
}

export function createSurveyData(employees: Employee[], today = new Date()): SurveyData {
    const iso = (offset: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    const questions = PULSE_TEMPLATE.map(q => ({ ...q }));
    const surveys: StoredSurvey[] = [
        {
            id: 1, title: 'Q3 engagement pulse', description: 'Ten questions, about five minutes. Anonymous.',
            questions, audience: 'Everyone', status: 'Closed', closesAt: iso(-60), createdBy: HR, openedAt: iso(-74), closedAt: iso(-60),
            respondents: [],
        },
        {
            id: 2, title: 'Q4 engagement pulse', description: 'Ten questions, about five minutes. Anonymous.',
            questions: questions.map(q => ({ ...q })), audience: 'Everyone', status: 'Open', closesAt: iso(10), createdBy: HR, openedAt: iso(-4),
            respondents: [],
        },
        {
            id: 3, title: 'Return to the office', description: 'How are the new office days working for Engineering?',
            questions: [
                { id: 'q1', kind: 'scale', text: 'Office days help me work with my team.' },
                { id: 'q2', kind: 'scale', text: 'I can focus when I am in the office.' },
                { id: 'comment', kind: 'text', text: 'What should we change about office days?' },
            ],
            audience: 'Engineering', status: 'Draft', closesAt: iso(30), createdBy: HR, respondents: [],
        },
    ];

    // Delivery is the least happy team; Design the happiest.
    const mood = (e: Employee) => (e.department === 'Delivery' ? -0.8 : e.department === 'Design' ? 0.4 : 0);
    const responses: StoredResponse[] = [];
    const respond = (survey: StoredSurvey, ids: number[], seed: number) => {
        const random = generator(seed);
        for (const id of ids) {
            const person = employees.find(e => e.id === id);
            if (!person) continue;
            survey.respondents.push(id);
            responses.push({ id: responses.length + 1, surveyId: survey.id, answers: answersFor(id, survey.id, mood(person), random), ...(person.department ? { department: person.department } : {}) });
        }
        survey.respondents.sort((a, b) => a - b);
    };
    respond(surveys[0], [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 16, 17, 18], 7);
    // Olivia and Charlotte haven't answered the open one yet.
    respond(surveys[1], [2, 3, 4, 5, 7, 8, 9, 11, 16], 11);
    // Responses are stored in a shuffled order, so their ids don't follow the respondent list either.
    const random = generator(3);
    for (let i = responses.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [responses[i], responses[j]] = [responses[j], responses[i]];
    }
    responses.forEach((r, i) => (r.id = i + 1));
    return { surveys, 'survey-responses': responses };
}
