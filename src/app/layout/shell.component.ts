import { Component, ElementRef, EnvironmentInjector, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { environment } from 'src/environments/environment';
import { loadDemoBackend } from '../demo/demo-interceptor';
import { AuthService } from '../services/auth.service';
import { HomeDataService } from '../services/home-data.service';
import { NotificationService } from '../services/notification.service';
import { PermissionsService } from '../services/permissions.service';
import { Permissions } from '../infrastructure/types/permissions';
import { FooterComponent } from '../shared/components/footer.component';
import { IconComponent, IconName } from '../shared/components/icon.component';
import { NotificationsPanelComponent } from '../shared/components/notifications-panel.component';
import { PeopleSectionsComponent } from '../shared/components/people-sections.component';
import { WordmarkComponent } from '../shared/components/wordmark.component';
import { currentPath, isUnder } from '../shared/functions/current-path';

type NavItem = {
  label: string;
  icon: IconName;
  link: string;
  /** URL prefixes that count as this destination (People also owns Projects). */
  match: string[];
  permission?: Permissions;
};

/**
 * The ACME app bar holds at most five destinations, so Projects lives under
 * People, in the second bar its pages share, rather than in this one.
 */
const NAV_ITEMS: NavItem[] = [
  { label: 'Home', icon: 'home', link: '/dashboard', match: ['/dashboard'] },
  { label: 'People', icon: 'users', link: '/employees', match: ['/employees', '/work/projects', '/compensation', '/performance', '/journeys', '/documents', '/surveys', '/benefits', '/audit'] },
  { label: 'Time off', icon: 'calendar', link: '/work/time-off', match: ['/work/time-off'] },
  { label: 'Hiring', icon: 'briefcase', link: '/recruitment', match: ['/recruitment'], permission: 'ManageHiring' },
  { label: 'Learning', icon: 'book', link: '/learning', match: ['/learning'] },
];

/**
 * Layout for signed-in pages: the ACME top bar (wordmark, up to five
 * destinations, then search, notifications and the signed-in user pushed
 * right), People's own section bar on the pages it owns, the page in a
 * centred 1200px container, and the footer. On phones the destinations move
 * to a tab bar at the bottom edge.
 *
 * The bar is full-width, opaque and sits at zero elevation, separated from
 * the page only by its bottom hairline. The current destination is ink text
 * on a surface-hover fill (the .acme-topbar__link[aria-current] rule).
 */
@Component({
  selector: 'app-shell',
  host: { '(document:keydown)': 'onKeydown($event)' },
  template: `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="acme-topbar topbar">
      <a routerLink="/dashboard" class="brand"><app-wordmark /><span class="visually-hidden"> People home</span></a>

      <nav class="acme-topbar__nav" aria-label="Main">
        @for (item of navItems(); track item.link) {
          <a class="acme-topbar__link" [routerLink]="item.link" [attr.aria-current]="isCurrent(item) ? 'page' : null">
            {{ item.label }}
            @if (item.link === '/dashboard' && decisionCount()) {
              <span class="count-pill" aria-hidden="true">{{ decisionCount() }}</span>
              <span class="visually-hidden">, {{ decisionCount() }} waiting on you</span>
            }
          </a>
        }
      </nav>

      <div class="acme-topbar__actions">
        <form class="search top-search" role="search" aria-label="Find a person" (submit)="runSearch($event)">
          <app-icon name="search" [size]="15" />
          <label class="visually-hidden" for="global-search">Find a person</label>
          <input id="global-search" #searchInput name="q" type="search" placeholder="Find a person"
            [value]="term()" (input)="term.set($any($event.target).value)" />
          <kbd aria-hidden="true">{{ shortcutHint }}</kbd>
        </form>

        <button class="btn btn-icon bell" type="button" aria-haspopup="dialog" (click)="notificationsOpen.set(true)">
          <app-icon name="bell" [size]="18" />
          @if (unreadCount()) {
            <span class="dot" aria-hidden="true"></span>
          }
          <span class="visually-hidden">Notifications: {{ unreadCount() }} unread</span>
        </button>

        @if (user(); as user) {
          <div class="user">
            <span class="initials" aria-hidden="true">{{ initials() }}</span>
            <span class="who">
              <strong>{{ user.name }}</strong>
              <span>{{ user.role }}</span>
            </span>
            <button class="btn btn-icon" type="button" (click)="signOut()" title="Sign out">
              <app-icon name="log-out" [size]="16" />
              <span class="visually-hidden">Sign out</span>
            </button>
          </div>
        }
      </div>
    </header>
    @if (inPeople()) {
      <app-people-sections />
    }

    <div class="main">
      <main id="main" class="content" tabindex="-1">
        <router-outlet />
      </main>
      <app-footer>
        @if (isDemo) {
          <button class="reset" type="button" (click)="resetDemo()">Reset demo data</button>
        }
      </app-footer>
    </div>

    <nav class="acme-tabbar tabbar" aria-label="Main">
      @for (item of navItems(); track item.link) {
        <a class="acme-tabbar__item" [routerLink]="item.link" [attr.aria-current]="isCurrent(item) ? 'page' : null">
          <app-icon [name]="item.icon" [size]="24" />
          <span>{{ item.label }}</span>
        </a>
      }
    </nav>

    @if (notificationsOpen()) {
      <app-notifications-panel (dismiss)="notificationsOpen.set(false)" />
    }
  `,
  styles: `
    :host { display: block; }

    .skip-link {
      position: absolute;
      left: var(--acme-space-4);
      top: -3rem;
      z-index: 40;
      padding: var(--acme-space-2) var(--acme-space-3);
      border-radius: var(--acme-radius-md);
      background: var(--acme-color-primary);
      color: var(--acme-color-on-primary);
    }
    .skip-link:focus { top: var(--acme-space-2); }

    /* Sticky but still opaque and at zero elevation: only the hairline. */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      min-block-size: var(--app-topbar-h);
      /* The bar runs edge to edge; what's in it lines up with the page. */
      padding-inline: max(var(--acme-gutter), (100% - var(--app-content-max)) / 2);
    }

    .tabbar { z-index: 20; }

    .reset {
      padding: var(--acme-space-1) 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .reset:hover { color: var(--acme-color-link); text-decoration: underline; }

    .brand { display: inline-flex; text-decoration: none; }

    .acme-topbar__link {
      display: inline-flex;
      align-items: center;
      gap: var(--acme-space-2);
      white-space: nowrap;
    }

    .top-search {
      flex: 0 1 13rem;
      min-height: var(--app-control-h-sm);
    }
    .top-search kbd {
      font: 500 11px var(--acme-font-mono);
      color: var(--acme-color-text-subtle);
    }

    .bell { position: relative; }
    .dot {
      position: absolute;
      /* From the centre: the button is larger on touch screens. */
      top: calc(50% - 13px);
      right: calc(50% - 12px);
      width: 8px;
      height: 8px;
      border-radius: var(--acme-radius-full);
      background: var(--acme-color-info);
      border: 2px solid var(--acme-color-canvas);
    }

    .user {
      display: flex;
      align-items: center;
      gap: var(--acme-space-2);
      padding-inline-start: var(--acme-space-3);
      margin-inline-start: var(--acme-space-1);
      border-inline-start: 1px solid var(--acme-color-border);
    }
    .initials {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      flex: none;
      border-radius: var(--acme-radius-full);
      background: var(--acme-color-surface-hover);
      color: var(--acme-color-text-muted);
      font: 600 12px var(--acme-font-sans);
    }
    .who { display: grid; min-width: 0; line-height: 1.25; }
    .who strong { font-size: 13px; font-weight: 600; white-space: nowrap; }
    .who > span { font-size: 12px; color: var(--acme-color-text-muted); white-space: nowrap; }

    .main { display: flex; flex-direction: column; min-height: calc(100dvh - var(--app-topbar-h)); }
    .content { flex: 1; }
    .content:focus { outline: none; }

    @media (max-width: 1100px) {
      .who { display: none; }
    }

    /* Tablets: the destinations drop to their own row and the search moves
       to the People page's own filter. Phones use the tab bar instead. */
    @media (max-width: 860px) {
      .top-search { display: none; }
    }
    @media (min-width: 640px) and (max-width: 860px) {
      .topbar { flex-wrap: wrap; row-gap: 0; padding-block: var(--acme-space-2) 0; }
      .acme-topbar__nav {
        order: 3;
        flex: 1 0 100%;
        margin-inline-start: calc(-1 * var(--acme-space-3));
        padding-block: var(--acme-space-1) var(--acme-space-2);
      }
    }
  `,
  // Default change detection on purpose: routed pages render inside this
  // outlet, and an OnPush shell would stop them refreshing after plain
  // property updates.
  imports: [
    RouterOutlet,
    RouterLink,
    FooterComponent,
    IconComponent,
    PeopleSectionsComponent,
    WordmarkComponent,
    NotificationsPanelComponent,
  ],
})
export class ShellComponent {
  private readonly authService = inject(AuthService);
  private readonly notificationService = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly injector = inject(EnvironmentInjector);
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  private readonly permissions = inject(PermissionsService);
  private readonly canHire = this.permissions.can('ManageHiring');

  /** Destinations this role can use; the rest are hidden, not greyed out. */
  navItems = computed(() =>
    NAV_ITEMS.filter((item) => !item.permission || (item.permission === 'ManageHiring' && this.canHire())),
  );

  private readonly path = currentPath();
  /** People's pages carry its section bar under the app bar. */
  inPeople = computed(() => this.isCurrent(NAV_ITEMS[1]));

  user = this.authService.currentUser;
  notificationsOpen = signal(false);
  term = signal('');

  unreadCount = computed(() => this.notificationService.unreadNotifications().length);

  private readonly home = inject(HomeDataService);

  /**
   * The Home count shows the same items the Home queue lists, so the app bar
   * and the page never disagree about how much is waiting.
   */
  decisionCount = computed(() => this.home.queue().length);

  initials = computed(() =>
    (this.user()?.name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join(''),
  );

  readonly isDemo = environment.demo;
  readonly shortcutHint = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
    ? '⌘K'
    : 'Ctrl K';

  constructor() {
    this.notificationService.connect();
    // The shell is built once per sign-in.
    this.home.start();
  }

  isCurrent(item: NavItem): boolean {
    return item.match.some((prefix) => isUnder(this.path(), prefix));
  }

  runSearch(event: Event) {
    event.preventDefault();
    const q = this.term().trim();
    this.router.navigate(['/employees'], { queryParams: q ? { q } : {} });
  }

  /** The search hint promises Cmd/Ctrl+K, so make it true. */
  onKeydown(event: KeyboardEvent) {
    if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this.searchInput()?.nativeElement.focus();
    }
  }

  signOut() {
    this.authService.logout().subscribe(() => this.router.navigate(['/login']));
  }

  resetDemo() {
    if (confirm('Reset all demo data to its original state? Your changes will be lost.')) {
      loadDemoBackend().then((DemoBackend) => {
        this.injector.get(DemoBackend).reset();
        localStorage.removeItem('notifications');
        location.reload();
      });
    }
  }
}
