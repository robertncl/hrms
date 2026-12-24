import { Routes } from '@angular/router';
import { CandidatesListComponent } from './candidates-list.component';
import { CandidateDetailsComponent } from './candidate-details.component';
import { candidateDetailsResolver } from 'src/app/shared/resolvers/candidate-details.resolver';

export const routes: Routes = [
    { path: '', redirectTo: 'candidates', pathMatch: 'full' },
    { path: 'candidates', pathMatch: 'full', component: CandidatesListComponent, title: 'Recruitment' },
    { path: 'candidates/new', loadComponent: () => import('./add-candidate.component').then((m) => m.AddCandidateComponent), title: 'Add a candidate' },
    { path: 'jobs', loadComponent: () => import('./jobs.component').then((m) => m.JobsComponent), title: 'Jobs' },
    { path: 'contracts', loadComponent: () => import('./contracts.component').then((m) => m.ContractsComponent), title: 'Contract staff' },
    { path: 'candidates/:id', component: CandidateDetailsComponent, title: 'Candidate', resolve: { candidate: candidateDetailsResolver } },
];