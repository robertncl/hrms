import { Routes } from '@angular/router';
import { PerformanceOverviewComponent } from './performance-overview.component';
import { ReviewComponent } from './review.component';

export const routes: Routes = [
  { path: '', component: PerformanceOverviewComponent, title: 'Performance' },
  // The API answers 404 for a review the viewer can't see, and the page says so.
  { path: 'reviews/:id', component: ReviewComponent, title: 'Review' },
];
