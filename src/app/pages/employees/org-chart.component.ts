import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { loadable } from 'src/app/shared/functions/loadable';
import { RouterLink } from '@angular/router';
import { Employee } from 'src/app/infrastructure/types/employee';
import { EmployeeService } from 'src/app/services/employee.service';
import { AvatarComponent } from 'src/app/shared/components/avatar.component';
import { IconComponent } from 'src/app/shared/components/icon.component';
import { OrgNode, managersOf, orgTree } from 'src/app/shared/functions/org';

const fullName = (e: Employee) => `${e.firstName} ${e.lastName}`;

/**
 * Who reports to whom, as a tree of disclosure lists. An indented tree (not a
 * wide box chart) so it reads the same on a phone and with a screen reader:
 * each manager's toggle says how many report to them and whether the list is
 * open.
 */
@Component({
  selector: 'app-org-chart',
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Org chart</h1>
          <p>{{ summary() }}</p>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" (click)="expandAll()">Expand all</button>
          <button class="btn" type="button" (click)="collapseAll()">Collapse all</button>
        </div>
      </div>

      <div class="toolbar" role="search" aria-label="Search the org chart">
        <div class="search">
          <app-icon name="search" [size]="16" />
          <label class="visually-hidden" for="org-search">Find someone in the org chart</label>
          <input id="org-search" type="search" placeholder="Find by name, job title or department"
            [value]="search()" (input)="search.set($any($event.target).value)" />
        </div>
        @if (term()) {
          <span class="muted small" role="status">
            {{ matches().size }} {{ matches().size === 1 ? 'match' : 'matches' }}
          </span>
        }
      </div>

      @if (employees().length) {
        @if (visible().length) {
          <ul class="org" role="list">
            <ng-container *ngTemplateOutlet="branch; context: { $implicit: visible(), level: 1 }" />
          </ul>
        } @else {
          <p class="empty-state">Nobody matches “{{ search() }}”.</p>
        }
      } @else if (people.failed()) {
        <div class="alert alert-error" role="alert">
          The org chart didn't load. <button class="link-btn" type="button" (click)="people.retry()">Try again</button>
        </div>
      } @else {
        <p class="loading">Loading the org chart…</p>
      }
    </div>

    <ng-template #branch let-nodes let-level="level">
      @for (node of nodes; track node.employee.id) {
        @let person = node.employee;
        @let open = isOpen(node);
        <li [attr.aria-level]="level">
          <div class="node" [class.is-match]="matches().has(person.id)" [class.is-focus]="focusId() === person.id"
            [id]="'org-' + person.id">
            <app-avatar [name]="name(person)" [src]="person.profilePicture" [away]="!person.isAvailable" size="2.25rem" />
            <div class="who">
              <a [routerLink]="['/employees/details', person.id]">{{ name(person) }}</a>
              <span class="muted small">
                {{ person.jobTitle || person.position }}{{ person.department ? ' · ' + person.department : '' }}{{ person.location ? ' · ' + person.location : '' }}
              </span>
            </div>
            @if (!person.isAvailable) {
              <span class="badge badge-info">Away</span>
            }
            @if (node.reports.length) {
              <button class="btn btn-sm btn-ghost toggle" type="button" [attr.aria-expanded]="open"
                [attr.aria-controls]="'org-reports-' + person.id" (click)="toggle(person.id)">
                <app-icon [name]="open ? 'chevron-down' : 'chevron-right'" [size]="14" />
                {{ node.reports.length }} {{ node.reports.length === 1 ? 'report' : 'reports' }}
                @if (node.teamSize > node.reports.length) {
                  <span class="muted">· team of {{ node.teamSize }}</span>
                }
                <span class="visually-hidden"> to {{ name(person) }}</span>
              </button>
            }
          </div>
          @if (node.reports.length && open) {
            <ul [id]="'org-reports-' + person.id" role="list">
              <ng-container *ngTemplateOutlet="branch; context: { $implicit: node.reports, level: level + 1 }" />
            </ul>
          }
        </li>
      }
    </ng-template>
  `,
  styles: `
    .toolbar { align-items: center; }
    .org, .org ul { list-style: none; margin: 0; padding: 0; }
    /* Each level steps in, with a rule down the left showing who belongs to whom. */
    .org ul {
      margin-inline-start: 1.1rem;
      padding-inline-start: 1.25rem;
      border-inline-start: 1px solid var(--acme-color-border);
    }
    .node {
      display: flex;
      align-items: center;
      gap: var(--acme-space-3);
      padding: var(--acme-space-2) var(--acme-space-3);
      margin: 2px 0;
      min-width: 0;
      scroll-margin-top: 6rem;
    }
    .node.is-match { background: var(--acme-color-selected-soft); }
    .node.is-focus { outline: 2px solid var(--acme-color-focus); outline-offset: -2px; }
    .who { display: grid; min-width: 0; flex: 1; line-height: 1.3; }
    .who a { font-weight: 600; color: var(--acme-color-text); text-decoration: none; }
    @media (pointer: coarse) { .who a { padding-block: 2px; } }
    .who a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .who .small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .toggle { flex: none; white-space: nowrap; }
    @media (max-width: 640px) {
      .org ul { margin-inline-start: 0.5rem; padding-inline-start: 0.75rem; }
      .node { flex-wrap: wrap; }
      /* Most of the row, so a manager's report count goes below the name instead of squeezing it. */
      .who { flex-basis: 60%; }
      .who .small { white-space: normal; }
      .toggle { margin-inline-start: calc(2.25rem + var(--acme-space-3)); }
    }
  `,
  imports: [RouterLink, NgTemplateOutlet, AvatarComponent, IconComponent],
})
export class OrgChartComponent {
  /** `?focus=<employee id>`: open the chart down to this person and highlight them. */
  focus = input<string>('');

  private readonly employeeService = inject(EmployeeService);
  readonly people = loadable(() => this.employeeService.getEmployees());
  readonly employees = computed((): Employee[] => this.people.value() ?? []);

  readonly search = signal('');
  readonly term = computed(() => this.search().trim().toLowerCase());
  /** Managers whose reports are hidden. Everyone starts open. */
  private readonly collapsed = signal(new Set<number>());

  readonly focusId = computed(() => {
    const id = Number(this.focus());
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  readonly tree = computed(() => orgTree(this.employees(), fullName));

  readonly summary = computed(() => {
    const people = this.employees().length;
    const lines = this.tree().filter((root) => root.reports.length).length;
    if (!people) return 'Who reports to whom.';
    return `${people} ${people === 1 ? 'person' : 'people'} in ${lines} ${lines === 1 ? 'reporting line' : 'reporting lines'}.`;
  });

  readonly matches = computed(() => {
    const term = this.term();
    if (!term) return new Set<number>();
    return new Set(
      this.employees()
        .filter((e) => `${fullName(e)} ${e.jobTitle ?? ''} ${e.position} ${e.department ?? ''}`.toLowerCase().includes(term))
        .map((e) => e.id),
    );
  });

  /** While searching: only the matches and the managers above them, everything else pruned. */
  readonly visible = computed(() => {
    if (!this.term()) return this.tree();
    const matches = this.matches();
    const prune = (nodes: OrgNode[]): OrgNode[] =>
      nodes.flatMap((node) => {
        const reports = prune(node.reports);
        return matches.has(node.employee.id) || reports.length ? [{ ...node, reports }] : [];
      });
    return prune(this.tree());
  });

  constructor() {
    // Opening the chart on someone: make sure every manager above them is open, then bring them into view.
    effect(() => {
      const id = this.focusId();
      const people = this.employees();
      if (id === null || !people.length) return;
      const above = new Set(managersOf(people, id));
      this.collapsed.update((set) => new Set([...set].filter((m) => !above.has(m))));
      queueMicrotask(() => document.getElementById(`org-${id}`)?.scrollIntoView?.({ block: 'center' }));
    });
  }

  name = fullName;

  /** A search shows every path it found, whatever was collapsed. */
  isOpen(node: OrgNode): boolean {
    return !!this.term() || !this.collapsed().has(node.employee.id);
  }

  toggle(id: number) {
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  expandAll() {
    this.collapsed.set(new Set());
  }

  collapseAll() {
    this.collapsed.set(new Set(this.employees().filter((e) => this.employees().some((r) => r.managerId === e.id)).map((e) => e.id)));
  }
}
