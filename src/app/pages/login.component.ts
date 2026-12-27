import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { AuthService } from '../services/auth.service';
import { failureMessage } from '../shared/functions/failure-message';
import { AuthLayoutComponent } from '../shared/components/auth-layout.component';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../demo/demo-accounts';
import { preloadDemoBackend } from '../demo/demo-interceptor';
import { environment } from 'src/environments/environment';

@Component({
  selector: 'app-login',
  template: `
    <app-auth-layout heading="Welcome back" subheading="Sign in to ACME People and pick up where you left off."
      [hasAside]="demoAccounts.length > 0">
      @if (ended()) {
        <p class="alert alert-info" role="status">Your session has ended. Sign in again to carry on.</p>
      }
      <form class="auth-form" (ngSubmit)="submit()">
        <div class="field">
          <label for="login-email">Work email</label>
          <input id="login-email" type="email" name="email" placeholder="you@acme.com"
            autocomplete="username" required [(ngModel)]="credentials.email" />
        </div>
        <div class="field">
          <label for="login-password">Password</label>
          <input id="login-password" type="password" name="password" autocomplete="current-password"
            required [(ngModel)]="credentials.password" />
        </div>

        @if (error()) {
          <p class="alert alert-error" role="alert">{{ error() }}</p>
        }

        <button class="btn btn-primary btn-block" type="submit"
          [disabled]="submitting() || !credentials.email || !credentials.password">
          {{ submitting() ? 'Signing in…' : 'Sign in' }}
        </button>
      </form>

      <p class="small muted">
        New to ACME People? <a routerLink="/registration">Create an account</a>
      </p>

      @if (demoAccounts.length) {
        <section aside class="demo" aria-labelledby="demo-title">
          <div>
            <h2 id="demo-title">Trying the demo?</h2>
            <p class="small muted">
              Each account sees ACME People as a different role. Pick one, then sign in.
              The password is <strong>{{ demoPassword }}</strong> for all of them.
            </p>
          </div>
          <ul class="acme-list acme-list--inset" role="list">
            @for (account of demoAccounts; track account.email) {
              <li>
                <button class="acme-list__row use" type="button" [attr.aria-pressed]="credentials.email === account.email"
                  (click)="useAccount(account.email)">
                  <span class="acme-list__body">
                    <span class="role">{{ account.role }}</span>
                    <span class="small muted">{{ account.name }}, <span class="email">{{ account.email }}</span></span>
                    <span class="summary">{{ account.summary }}</span>
                  </span>
                  @if (credentials.email === account.email) {
                    <span class="chosen">Selected</span>
                  }
                </button>
              </li>
            }
          </ul>
        </section>
      }
    </app-auth-layout>
    `,
  styles: `
    .auth-form { display: grid; gap: var(--acme-space-4); }

    .demo { display: grid; gap: var(--acme-space-5); }
    .demo h2 { margin: 0 0 var(--acme-space-2); font-size: var(--acme-text-xl); }

    /* The demo accounts are the fastest way in, so each is one click
       rather than an address to retype. */
    .use .acme-list__body { gap: 2px; }
    .use[aria-pressed='true'] { background: var(--acme-color-selected-soft); }
    .role { font-size: var(--acme-text-sm); font-weight: 600; }
    .summary { font-size: var(--acme-text-xs); color: var(--acme-color-text-muted); }
    .chosen { font-size: var(--acme-text-xs); font-weight: 600; color: var(--acme-color-link); }
  `,
  standalone: true,
  imports: [FormsModule, RouterLink, AuthLayoutComponent],
})
export class LoginComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  /** `?ended=1`: sent here because the session ran out, not by choice. */
  ended = input<string>('');

  credentials = { email: '', password: '' };
  submitting = signal(false);
  error = signal('');
  readonly demoAccounts = environment.demo ? DEMO_ACCOUNTS : [];
  readonly demoPassword = DEMO_PASSWORD;

  constructor() {
    preloadDemoBackend();
  }

  useAccount(email: string) {
    this.credentials = { email, password: DEMO_PASSWORD };
    this.error.set('');
  }

  submit() {
    if (this.credentials.email && this.credentials.password) {
      this.submitting.set(true);
      this.error.set('');
      this.authService.login(this.credentials).pipe(
        finalize(() => this.submitting.set(false)),
      ).subscribe({
        next: () => this.router.navigateByUrl('/dashboard'),
        error: (error: unknown) => this.error.set(failureMessage(error, "That didn't work. Check the email and password and try again.")),
      });
    }
  }
}
