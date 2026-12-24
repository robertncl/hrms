import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** The pages under Hiring. */
@Component({
  selector: 'app-hiring-sections',
  template: `
    <nav class="tabs" aria-label="Hiring">
      <a class="tab" routerLink="/recruitment/candidates" routerLinkActive="is-active" ariaCurrentWhenActive="page">Candidates</a>
      <a class="tab" routerLink="/recruitment/jobs" routerLinkActive="is-active" ariaCurrentWhenActive="page">Jobs</a>
      <a class="tab" routerLink="/recruitment/contracts" routerLinkActive="is-active" ariaCurrentWhenActive="page">Contract staff</a>
    </nav>
  `,
  styles: `:host { display: block; }`,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HiringSectionsComponent {}
