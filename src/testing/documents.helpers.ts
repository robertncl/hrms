import { makePdf as pdf } from 'src/app/shared/functions/documents';
import { offsetDate } from 'src/app/shared/functions/journeys';
import { toIsoDate } from 'src/app/shared/functions/dates';

/** A small real PDF for upload tests. */
export const makePdf = () => pdf('Test', ['A line']);
export const offsetDays = (days: number) => offsetDate(toIsoDate(new Date()), days);
