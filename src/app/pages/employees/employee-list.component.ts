import {
  Component,
  ElementRef,
  viewChildren,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { loadable } from 'src/app/shared/functions/loadable';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { DEPARTMENTS, Employee } from 'src/app/infrastructure/types/employee';
import { EmployeeService } from 'src/app/services/employee.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { inScope } from 'src/app/shared/functions/org';
import { ProjectService } from 'src/app/services/project.service';
import { TimeOffRequestService } from 'src/app/services/time-off-request.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { IconComponent } from 'src/app/shared/components/icon.component';
import { StatusIconComponent, StatusVariant } from 'src/app/shared/components/status-icon.component';
import { compactWindow } from 'src/app/shared/functions/compact-window';
import { tabKeyTarget } from 'src/app/shared/functions/tab-keys';
import { awayLabels, employeeProjectNames, toCsv } from './people-table';

const PAGE_SIZE = 12;

@Component({
  selector: 'app-employee-list',
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>People</h1>
          <p>{{ summary() }}</p>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" [disabled]="!loaded()" (click)="exportCsv()">Export CSV</button>
          @if (canAdd()) {
            <a class="btn btn-primary" routerLink="/employees/create">Add person</a>
          }
        </div>
      </div>

      <div class="filter-stack">
      <div class="tabs" role="tablist" aria-label="Filter by role">
        @for (chip of chips(); track chip.position; let i = $index) {
          <button #roleTab class="tab" type="button" role="tab" [id]="'people-tab-' + (chip.position || 'all')" aria-controls="people-panel"
            [attr.aria-selected]="positionFilter() === chip.position"
            [tabIndex]="positionFilter() === chip.position ? 0 : -1"
            (click)="setPosition(chip.position)" (keydown)="onTabKey($event, i)">{{ chip.label }} <span class="tab-count">{{ chip.count }}</span></button>
        }
      </div>

      <div class="filter-row" role="search" aria-label="Filter people">
        <div class="field grow">
          <label for="employee-search">Search</label>
          <input id="employee-search" type="search" placeholder="Name, email or job title"
            [value]="search()" (input)="onSearch($any($event.target).value)" />
        </div>
        <div class="field">
          <label for="employee-department">Department</label>
          <!-- [selected] per option, not [value] on the select: the value would be set before the options exist. -->
          <select id="employee-department" (change)="setDepartment($any($event.target).value)">
            <option value="" [selected]="!departmentFilter()">All departments</option>
            @for (department of departments; track department) {
              <option [value]="department" [selected]="department === departmentFilter()">{{ department }}</option>
            }
          </select>
        </div>
        <label class="acme-switch">
          <input type="checkbox" role="switch" [checked]="awayOnly()" (change)="setAwayOnly($any($event.target).checked)" />
          <span>Away only</span>
        </label>
      </div>
      </div>

      <div id="people-panel" role="tabpanel" [attr.aria-labelledby]="'people-tab-' + (positionFilter() || 'all')" [class.table-wrap]="!compact() && !failed()">
        @if (failed()) {
          <div class="alert alert-error" role="alert">
            People didn't load. <button class="link-btn" type="button" (click)="retry()">Try again</button>
          </div>
        } @else if (compact()) {
          <ul class="acme-list" role="list" aria-label="People">
            @for (employee of pageRows(); track employee.id) {
              <li>
                <a class="acme-list__row" [routerLink]="['/employees/details', employee.id]">
                  <app-avatar [name]="employee.firstName + ' ' + employee.lastName"
                    [src]="employee.profilePicture" [away]="!employee.isAvailable" size="2.25rem" />
                  <span class="acme-list__body">
                    <span class="acme-list__title">{{ employee.firstName }} {{ employee.lastName }}</span>
                    <span class="acme-list__meta">{{ employee.jobTitle || employee.position }}</span>
                  </span>
                  @if (statusTone(employee); as tone) {
                    <span class="badge" [class.badge-info]="tone === 'info'" [class.badge-warning]="tone === 'warning'">
                      <app-status-icon [variant]="tone" [size]="12" />
                      {{ statusLabel(employee).split(' until ')[0] }}
                    </span>
                  }
                  <app-icon class="acme-list__chevron" name="chevron-right" [size]="20" />
                </a>
              </li>
            } @empty {
              <li class="empty-state">{{ emptyMessage() }}</li>
            }
          </ul>
        } @else {
        <div class="scroller" role="region" aria-label="People" tabindex="0">
        <table class="data-table">
          <caption class="visually-hidden">People</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Job title</th>
              <th scope="col">Department</th>
              <th scope="col">Level</th>
              <th scope="col">Status</th>
              <th scope="col">Projects</th>
              <th scope="col" class="actions"><span class="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (employee of pageRows(); track employee.id) {
              <tr>
                <td>
                  <div class="person">
                    <app-avatar [name]="employee.firstName + ' ' + employee.lastName"
                      [src]="employee.profilePicture" [away]="!employee.isAvailable" />
                    <div>
                      <a [routerLink]="['/employees/details', employee.id]">
                        {{ employee.firstName }} {{ employee.lastName }}
                      </a>
                      <span class="muted">{{ employee.email }}{{ employee.employmentType === 'Contract' ? ' · contract' : '' }}</span>
                    </div>
                  </div>
                </td>
                <td data-label="Job title">{{ employee.jobTitle || employee.position }}</td>
                <td class="muted" data-label="Department">{{ employee.department || '—' }}</td>
                <td class="muted" data-label="Level">{{ employee.level }}</td>
                <td data-label="Status">
                  @if (statusTone(employee); as tone) {
                    <span class="badge status-badge" [class.badge-info]="tone === 'info'" [class.badge-warning]="tone === 'warning'">
                      <app-status-icon [variant]="tone" [size]="12" />
                      {{ statusLabel(employee) }}
                    </span>
                  } @else {
                    <span class="muted status-badge">{{ statusLabel(employee) }}</span>
                  }
                </td>
                <td class="muted projects" data-label="Projects">{{ projectNames()[employee.id] || '—' }}</td>
                <td class="actions">
                  @if (canEditPerson(employee)) {
                    <a class="btn btn-sm btn-ghost" [routerLink]="['/employees/edit', employee.id]">
                      Edit<span class="visually-hidden"> {{ employee.firstName }} {{ employee.lastName }}</span>
                    </a>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="empty-state">
                  {{ emptyMessage() }}
                </td>
              </tr>
            }
          </tbody>
        </table>
        </div>
        }

        @if (filtered().length) {
          <div class="table-footer">
            <span role="status">Showing {{ rangeStart() }}–{{ rangeEnd() }} of {{ filtered().length }}</span>
            <span class="pager">
              <button class="btn btn-sm" type="button" [disabled]="page() === 0"
                (click)="page.set(page() - 1)">Previous</button>
              <button class="btn btn-sm" type="button" [disabled]="rangeEnd() >= filtered().length"
                (click)="page.set(page() + 1)">Next</button>
            </span>
          </div>
        }
      </div>
    </div>
    `,
  styles: `
    .scroller { overflow-x: auto; }
    /* Tablets drop level and projects, which the profile has, to keep status in view. */
    @media (max-width: 860px) {
      :is(th, td):is(:nth-child(4), :nth-child(6)) { display: none; }
    }
    .projects {
      max-width: 14rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pager { display: flex; gap: var(--acme-space-2); }
    /* On a phone the list and its pager run edge to edge. */
    .acme-list { margin-inline: calc(-1 * var(--acme-gutter)); border-top: 1px solid var(--acme-color-border); }
    .acme-list + .table-footer { margin-inline: calc(-1 * var(--acme-gutter)); border-top: 0; }

    @media (max-width: 860px) {
      .projects { max-width: none; white-space: normal; }
    }
  `,
  standalone: true,
  imports: [RouterLink, AvatarComponent, IconComponent, StatusIconComponent],
})
export class EmployeeListComponent {
  private readonly employeeService = inject(EmployeeService);
  private readonly projectService = inject(ProjectService);
  private readonly timeOffRequestService = inject(TimeOffRequestService);
  private readonly permissions = inject(PermissionsService);

  canAdd = this.permissions.can('CreateEmployee');
  private readonly canEdit = this.permissions.can('EditEmployeeGeneralDetails');
  private readonly access = inject(AccessScope);
  /** Whom this viewer may edit: everyone for HR, their reporting line for a lead. */
  private readonly scope = computed(() => this.access.of(this.employees()));
  readonly departments = DEPARTMENTS;
  readonly compact = compactWindow();

  readonly positions: Employee['position'][] = ['Developer', 'Designer', 'QA', 'Manager'];

  private readonly roleTabs = viewChildren<ElementRef<HTMLButtonElement>>('roleTab');

  /** Bound from `?position=` (links from Home) and `?q=` (app bar search). */
  position = input<string>('');
  query = input<string>('', { alias: 'q' });
  /** Bound from `?department=`. */
  department = input<string>('');

  positionFilter = linkedSignal(() => this.position() ?? '');
  search = linkedSignal(() => this.query() ?? '');
  departmentFilter = linkedSignal(() => this.department() ?? '');
  awayOnly = signal(false);
  page = signal(0);

  private readonly people = loadable(() =>
    forkJoin({
      employees: this.employeeService.getEmployees(),
      projects: this.projectService.getProjects(),
      requests: this.timeOffRequestService.getRequests(),
    }),
  );

  private readonly result = this.people.value;
  failed = this.people.failed;
  retry = this.people.retry;

  employees = computed(() => this.result()?.employees ?? []);
  loaded = computed(() => this.result() !== undefined);

  /** Project names per employee, for the Projects column. */
  projectNames = computed(() => employeeProjectNames(this.result()?.projects ?? []));

  /** "Vacation until 20 Oct", or "Away until 20 Oct", for whoever is signed off across today. */
  private readonly away = computed(() => awayLabels(this.result()?.requests ?? []));

  chips = computed(() => {
    const employees = this.employees();
    return [
      { position: '', label: 'All', count: employees.length },
      ...this.positions.map((position) => ({
        position,
        label: position === 'QA' ? 'QA' : `${position}s`,
        count: employees.filter((e) => e.position === position).length,
      })),
    ];
  });

  filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const position = this.positionFilter();
    const awayOnly = this.awayOnly();
    const department = this.departmentFilter();
    return this.employees().filter(
      (e) =>
        (!position || e.position === position) &&
        (!department || e.department === department) &&
        (!awayOnly || !e.isAvailable) &&
        (!term ||
          `${e.firstName} ${e.lastName} ${e.email} ${e.jobTitle ?? ''} ${e.department ?? ''}`.toLowerCase().includes(term)),
    );
  });

  pageRows = computed(() => {
    const start = this.page() * PAGE_SIZE;
    return this.filtered().slice(start, start + PAGE_SIZE);
  });

  rangeStart = computed(() => (this.filtered().length ? this.page() * PAGE_SIZE + 1 : 0));
  rangeEnd = computed(() => Math.min(this.filtered().length, (this.page() + 1) * PAGE_SIZE));

  summary = computed(() => {
    const total = this.employees().length;
    if (this.failed()) return 'Everyone who works here.';
    if (!total) return this.loaded() ? 'Nobody here yet.' : 'Loading people…';
    const away = this.employees().filter((e) => !e.isAvailable).length;
    const people = `${total} ${total === 1 ? 'person' : 'people'}`;
    return away ? `${people}, ${away} of them away today.` : `${people}, everyone in today.`;
  });

  emptyMessage = computed(() =>
    this.loaded() ? 'Nobody matches those filters. Clear the search or pick another department.' : 'Loading people…',
  );

  statusLabel(employee: Employee): string {
    return employee.isAvailable ? 'Available' : (this.away()[employee.id] ?? 'Away');
  }

  /** Being in needs no badge; sick leave is a warning, any other absence info. */
  statusTone(employee: Employee): StatusVariant | null {
    if (employee.isAvailable) return null;
    return this.statusLabel(employee).startsWith('Sick') ? 'warning' : 'info';
  }

  /** Arrow keys, Home and End move between the role tabs. */
  onTabKey(event: KeyboardEvent, index: number) {
    const chips = this.chips();
    const next = tabKeyTarget(event.key, index, chips.length);
    if (next === null) return;
    event.preventDefault();
    this.setPosition(chips[next].position);
    this.roleTabs()[next]?.nativeElement.focus();
  }

  // Filtering changes the result set, so start again from the first page.
  onSearch(value: string) {
    this.search.set(value);
    this.page.set(0);
  }

  setPosition(position: string) {
    this.positionFilter.set(position);
    this.page.set(0);
  }

  setDepartment(department: string) {
    this.departmentFilter.set(department);
    this.page.set(0);
  }

  canEditPerson(employee: Employee): boolean {
    return this.canEdit() && inScope(this.scope(), employee.id);
  }

  setAwayOnly(value: boolean) {
    this.awayOnly.set(value);
    this.page.set(0);
  }

  exportCsv() {
    const csv = toCsv(this.filtered(), this.projectNames(), (e) => this.statusLabel(e));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'acme-people.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
}
