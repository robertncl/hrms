import { Routes } from '@angular/router';
import { JourneyComponent } from './journey.component';
import { JourneysOverviewComponent } from './journeys-overview.component';

export const routes: Routes = [
  { path: '', component: JourneysOverviewComponent, title: 'Onboarding' },
  // The API answers 404 for a journey the viewer can't see, and the page says so.
  { path: ':id', component: JourneyComponent, title: 'Onboarding' },
];
