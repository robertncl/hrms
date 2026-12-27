import { Routes } from '@angular/router';
import { ShellComponent } from './layout/shell.component';
import { InfoPageComponent } from './pages/info-page.component';
import { authGuard, guestGuard } from './shared/guards/auth.guard';
import { permissionGuard } from './shared/guards/permission.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in',
    // Lazy, like registration: someone already signed in never needs it, or the forms package it brings.
    loadComponent: () => import('./pages/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'registration',
    canActivate: [guestGuard],
    title: 'Create account',
    loadComponent: () => {
      return import('./pages/registration.component').then(
        (m) => m.RegistrationComponent
      );
    },
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        title: 'Dashboard',
        data: { preload: true },
        loadComponent: () => {
          return import('./pages/dashboard.component').then((m) => m.DashboardComponent);
        },
      },
      {
        path: 'employees',
        data: { preload: true },
        loadChildren: () => {
          return import('./pages/employees/employees.routes').then((m) => m.routes);
        },
      },
      {
        path: 'recruitment',
        data: { preload: true },
        canActivate: [permissionGuard('ManageHiring', '/dashboard')],
        loadChildren: () => {
          return import('./pages/recruitment/recruitment.routes').then((m) => m.routes);
        },
      },
      {
        path: 'learning',
        data: { preload: true },
        loadChildren: () => {
          return import('./pages/learning/learning.routes').then((m) => m.routes);
        },
      },
      {
        path: 'benefits',
        title: 'Benefits',
        loadComponent: () => {
          return import('./pages/benefits/benefits.component').then((m) => m.BenefitsComponent);
        },
      },
      {
        path: 'surveys',
        loadChildren: () => {
          return import('./pages/surveys/surveys.routes').then((m) => m.routes);
        },
      },
      {
        path: 'documents',
        title: 'Documents',
        loadComponent: () => {
          return import('./pages/documents/documents.component').then((m) => m.DocumentsComponent);
        },
      },
      {
        path: 'audit',
        title: 'Audit log',
        canActivate: [permissionGuard('ViewAuditLog', '/employees')],
        loadComponent: () => {
          return import('./pages/audit/audit-log.component').then((m) => m.AuditLogComponent);
        },
      },
      {
        path: 'journeys',
        loadChildren: () => {
          return import('./pages/journeys/journeys.routes').then((m) => m.routes);
        },
      },
      {
        path: 'performance',
        loadChildren: () => {
          return import('./pages/performance/performance.routes').then((m) => m.routes);
        },
      },
      {
        path: 'compensation',
        loadChildren: () => {
          return import('./pages/compensation/compensation.routes').then((m) => m.routes);
        },
      },
      {
        path: 'work',
        data: { preload: true },
        loadChildren: () => {
          return import('./pages/work/work.routes').then((m) => m.routes);
        },
      },
      {
        path: 'terms',
        component: InfoPageComponent,
        title: 'Terms of Service',
        data: { heading: 'Terms of Service', body: 'Use this demo to explore how an HR management system can work. There are no warranties, and the data may be reset at any time.' },
      },
      {
        path: 'privacy',
        component: InfoPageComponent,
        title: 'Privacy Policy',
        data: { heading: 'Privacy Policy', body: 'No personal data leaves your browser. Accounts, employees and requests you create are kept in local storage on this device.' },
      },
      {
        path: 'cookies',
        component: InfoPageComponent,
        title: 'Cookies Policy',
        data: { heading: 'Cookies Policy', body: 'The demo sets no cookies. It uses session storage for your sign-in and local storage for demo data.' },
      },
      {
        path: '**',
        title: 'Page not found',
        loadComponent: () => {
          return import('./pages/not-found.component').then((m) => m.NotFoundComponent);
        },
      },
    ],
  },
];
