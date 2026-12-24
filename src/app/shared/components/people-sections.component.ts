import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from 'src/app/services/auth.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { currentPath, isUnder } from '../functions/current-path';

type Section = { label: string; link: string; /** URL prefix of the section's pages. */ match: string };

/**
 * The second bar under the app bar, on every page People owns. The app bar
 * holds at most five destinations, so People, the org chart, Projects and the
 * rest share one. These are links between pages, not tabs: the design system
 * keeps tabs for switching views within a page, and to six at most.
 *
 * Compensation is there for people who can see others' pay; everyone else
 * with a People record gets their own pay instead.
 */
@Component({
  selector: 'app-people-sections',
  template: `
    <nav aria-label="People sections">
      @for (section of sections(); track section.link) {
        <a class="acme-topbar__link" [routerLink]="section.link"
          [attr.aria-current]="current() === section ? 'page' : null">{{ section.label }}</a>
      }
    </nav>
  `,
  styles: `
    :host { display: block; border-block-end: 1px solid var(--acme-color-border); }
    nav {
      display: flex;
      gap: var(--acme-space-1);
      max-width: calc(var(--app-content-max) + 2 * var(--acme-gutter));
      margin-inline: auto;
      padding: var(--acme-space-2) var(--acme-gutter);
      overflow-x: auto;
      scrollbar-width: none;
      white-space: nowrap;
    }
    /* The first label, not its padding, lines up with the page below. */
    a:first-child { margin-inline-start: calc(-1 * var(--acme-space-3)); }
    /* The bar scrolls: a ring outside the link would be cut. */
    a:focus-visible { outline-offset: -2px; }
  `,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeopleSectionsComponent {
  private readonly permissions = inject(PermissionsService);
  private readonly canViewPay = this.permissions.can('ViewCompensation');
  private readonly canAudit = this.permissions.can('ViewAuditLog');
  private readonly user = inject(AuthService).currentUser;
  private readonly path = currentPath();

  constructor() {
    // On phones the bar is wider than the screen: bring the current section into it.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterRenderEffect(() => {
      if (!this.current()) return;
      const nav = host.querySelector('nav')!;
      const link = nav.querySelector<HTMLElement>('[aria-current]');
      if (link) nav.scrollLeft = link.offsetLeft - nav.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
    });
  }

  readonly sections = computed<Section[]>(() => {
    const ownId = this.user()?.employeeId;
    return [
      { label: 'People', link: '/employees/list', match: '/employees' },
      { label: 'Org chart', link: '/employees/org', match: '/employees/org' },
      { label: 'Projects', link: '/work/projects', match: '/work/projects' },
      { label: 'Performance', link: '/performance', match: '/performance' },
      { label: 'Onboarding', link: '/journeys', match: '/journeys' },
      { label: 'Documents', link: '/documents', match: '/documents' },
      { label: 'Surveys', link: '/surveys', match: '/surveys' },
      { label: 'Benefits', link: '/benefits', match: '/benefits' },
      ...(this.canViewPay()
        ? [{ label: 'Compensation', link: '/compensation', match: '/compensation' }]
        : ownId
          ? [{ label: 'Your pay', link: `/compensation/${ownId}`, match: '/compensation' }]
          : []),
      ...(this.canAudit() ? [{ label: 'Audit log', link: '/audit', match: '/audit' }] : []),
    ];
  });

  /** The longest match wins, so the org chart isn't also "People"; a profile is. */
  readonly current = computed(() =>
    this.sections()
      .filter((section) => isUnder(this.path(), section.match))
      .sort((a, b) => b.match.length - a.match.length)[0],
  );
}
