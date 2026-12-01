import { Routes } from '@angular/router';
import { SurveyComponent } from './survey.component';
import { SurveysComponent } from './surveys.component';

export const routes: Routes = [
  { path: '', component: SurveysComponent, title: 'Surveys' },
  // The API answers 404 for a survey that isn't open to the viewer, and the page says so.
  { path: ':id', component: SurveyComponent, title: 'Survey' },
];
