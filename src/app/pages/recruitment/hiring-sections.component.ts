import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** The pages under Hiring. Links, not tabs: tabs switch views within a page, as Board and List do. */
@Component({
  selector: 'app-hiring-sections',
  template: `
    <nav aria-label="Hiring">
      <a class="acme-topbar__link" routerLink="/recruitment/candidates" routerLinkActive ariaCurrentWhenActive="page">Candidates</a>
      <a class="acme-topbar__link" routerLink="/recruitment/jobs" routerLinkActive ariaCurrentWhenActive="page">Jobs</a>
      <a class="acme-topbar__link" routerLink="/recruitment/contracts" routerLinkActive ariaCurrentWhenActive="page">Contract staff</a>
    </nav>
  `,
  styles: `
    :host { display: block; }
    /* The first label, not its padding, lines up with the page below. */
    nav { display: flex; gap: var(--acme-space-1); overflow-x: auto; white-space: nowrap; margin-inline-start: calc(-1 * var(--acme-space-3)); }
    a:focus-visible { outline-offset: -2px; }
  `,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HiringSectionsComponent {}
