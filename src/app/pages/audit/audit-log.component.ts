import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { loadable } from 'src/app/shared/functions/loadable';
import { EMPTY, Subject, catchError, debounceTime, map, switchMap } from 'rxjs';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AUDIT_ACTIONS, AUDIT_ENTITY_LABELS, AuditEntry, AuditQuery } from 'src/app/infrastructure/types/audit';
import { AuditService } from 'src/app/services/audit.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { csvCell } from 'src/app/pages/employees/people-table';

const PAGE = 50;
/** How long typing has to pause before the log is searched. */
const TYPING_PAUSE_MS = 250;

/**
 * Who changed what, and when. Every change, refusal and sign-in the API
 * handled, newest first. Nothing here can be edited.
 */
@Component({
  selector: 'app-audit-log',
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Audit log</h1>
          <p>
            {{ total() === null ? 'Every change, refusal and sign-in, newest first.' : total() + ' ' + (total() === 1 ? 'entry' : 'entries') + (filtered() ? ' match.' : ' in all.') }}
            Entries can't be changed or removed.
          </p>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" (click)="exportCsv()" [disabled]="!entries().length">Export CSV</button>
        </div>
      </div>

      <div class="toolbar filters" role="search" aria-label="Filter the log">
        <label class="visually-hidden" for="audit-search">Search the log</label>
        <input id="audit-search" class="input" type="search" placeholder="Search who or what" [value]="typed()"
          (input)="type($any($event.target).value)" />
        <label class="visually-hidden" for="audit-entity">Kind of record</label>
        <select id="audit-entity" class="input" (change)="entity.set($any($event.target).value)">
          <option value="" [selected]="!entity()">Every kind</option>
          @for (option of entities; track option.value) {
            <option [value]="option.value" [selected]="option.value === entity()">{{ option.label }}</option>
          }
        </select>
        <label class="visually-hidden" for="audit-action">Action</label>
        <select id="audit-action" class="input" (change)="action.set($any($event.target).value)">
          <option value="" [selected]="!action()">Every action</option>
          @for (a of actions; track a) {
            <option [value]="a" [selected]="a === action()">{{ a }}</option>
          }
        </select>
        <label class="visually-hidden" for="audit-person">About</label>
        <select id="audit-person" class="input" (change)="person.set($any($event.target).value)">
          <option value="" [selected]="!person()">About anyone</option>
          @for (p of people(); track p.id) {
            <option [value]="p.id" [selected]="String(p.id) === person()">{{ p.firstName }} {{ p.lastName }}</option>
          }
        </select>
        <div class="dates">
          <label class="date"><span>From</span>
            <input class="input" type="date" [value]="from()" (input)="from.set($any($event.target).value)" />
          </label>
          <label class="date"><span>To</span>
            <input class="input" type="date" [value]="to()" (input)="to.set($any($event.target).value)" />
          </label>
        </div>
        @if (filtered()) {
          <button class="btn btn-sm btn-ghost" type="button" (click)="clear()">Clear filters</button>
        }
      </div>

      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }

      @if (entries().length) {
        <ol class="log" role="list">
          @for (entry of entries(); track entry.id) {
            <li [class.is-refused]="entry.action === 'Refused' || entry.action === 'Sign-in failed'">
              <time [attr.datetime]="entry.at">{{ when(entry.at) }}</time>
              <div class="body">
                <div class="line">
                  <span class="badge" [class.badge-critical]="entry.action === 'Refused' || entry.action === 'Sign-in failed'">{{ entry.action }}</span>
                  <strong>{{ entry.summary }}</strong>
                </div>
                <span class="muted small">
                  {{ entry.actor }}{{ entry.actorRole ? ' · ' + entry.actorRole : '' }} · {{ entityLabel(entry.entity) }}{{ entry.entityId ? ' #' + entry.entityId : '' }}
                  @if (entry.employeeId && entry.entity !== 'employees') {
                    · <a [routerLink]="['/employees/details', entry.employeeId]">profile</a>
                  }
                </span>
                @if (entry.changes?.length) {
                  <details>
                    <summary>{{ entry.changes!.length }} {{ entry.changes!.length === 1 ? 'field' : 'fields' }}</summary>
                    <table class="changes">
                      <thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
                      <tbody>
                        @for (change of entry.changes; track change.field) {
                          <tr><th scope="row">{{ change.field }}</th><td>{{ change.from ?? '—' }}</td><td>{{ change.to ?? '—' }}</td></tr>
                        }
                      </tbody>
                    </table>
                  </details>
                }
              </div>
            </li>
          }
        </ol>
        @if (entries().length < (total() ?? 0)) {
          <button class="btn more" type="button" [disabled]="loading()" (click)="loadMore()">
            {{ loading() ? 'Loading…' : 'Show ' + nextCount() + ' more' }}
          </button>
        }
      } @else if (loading()) {
        <p class="loading">Loading the log…</p>
      } @else if (!error()) {
        <p class="empty-state">Nothing matches those filters.</p>
      }
    </div>
  `,
  styles: `
    .filters { flex-wrap: wrap; align-items: flex-end; }
    /* Narrow enough that every filter fits one row at full width; the two dates wrap as a pair. */
    .filters input[type='search'] { flex: 1 1 13rem; max-width: 20rem; }
    @media (max-width: 640px) { .filters input[type='search'] { max-width: none; } }
    .filters .dates { display: flex; gap: var(--acme-space-3); }
    .filters .date { display: grid; gap: 2px; font-size: var(--acme-text-xs); color: var(--acme-color-text-muted); }
    .log { list-style: none; margin: 0; padding: 0; }
    .log li {
      display: grid; grid-template-columns: 10rem minmax(0, 1fr); gap: var(--acme-space-4);
      padding: var(--acme-space-3) 0; border-top: 1px solid var(--acme-color-border);
    }
    .log time { font-size: var(--acme-text-sm); color: var(--acme-color-text-muted); font-variant-numeric: tabular-nums; }
    .body { display: grid; gap: 2px; min-width: 0; }
    .line { display: flex; gap: var(--acme-space-2); align-items: baseline; flex-wrap: wrap; }
    .line strong { font-weight: 600; overflow-wrap: anywhere; }
    details summary { cursor: pointer; font-size: var(--acme-text-sm); color: var(--acme-color-link); }
    .changes { margin-top: var(--acme-space-2); border-collapse: collapse; font-size: var(--acme-text-sm); width: 100%; table-layout: fixed; }
    .changes th, .changes td { text-align: left; padding: 2px var(--acme-space-3) 2px 0; vertical-align: top; overflow-wrap: anywhere; }
    .changes thead th { color: var(--acme-color-text-muted); font-weight: 500; }
    .more { justify-self: start; }
    @media (max-width: 640px) {
      .log li { grid-template-columns: minmax(0, 1fr); gap: var(--acme-space-1); }
    }
  `,
  imports: [RouterLink],
})
export class AuditLogComponent {
  /** `?employeeId=` from a profile's History link. */
  employeeId = input<string>('');

  private readonly audit = inject(AuditService);
  private readonly employees = inject(EmployeeService);
  private readonly peopleList = loadable(() => this.employees.getEmployees());
  readonly people = computed(() => this.peopleList.value() ?? []);
  readonly actions = AUDIT_ACTIONS;
  readonly entities = Object.entries(AUDIT_ENTITY_LABELS).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  readonly String = String;

  /** What is in the search box; `q` follows it once typing pauses. */
  readonly typed = signal('');
  private readonly typing = new Subject<string>();
  readonly q = signal('');
  readonly entity = signal('');
  readonly action = signal('');
  readonly person = signal('');
  readonly from = signal('');
  readonly to = signal('');

  readonly entries = signal<AuditEntry[]>([]);
  readonly total = signal<number | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  readonly filtered = computed(() => !!(this.q() || this.entity() || this.action() || this.person() || this.from() || this.to()));
  readonly nextCount = computed(() => Math.min(PAGE, (this.total() ?? 0) - this.entries().length));

  private readonly query = computed<AuditQuery>(() => ({
    q: this.q().trim() || undefined,
    entity: this.entity() || undefined,
    action: this.action() || undefined,
    employeeId: this.person() ? Number(this.person()) : undefined,
    from: this.from() || undefined,
    to: this.to() || undefined,
  }));

  private readonly loads = new Subject<{ query: AuditQuery; offset: number }>();

  constructor() {
    this.typing.pipe(debounceTime(TYPING_PAUSE_MS), takeUntilDestroyed()).subscribe((q) => this.q.set(q));
    // switchMap: a slower answer to earlier filters must not replace the current ones.
    this.loads.pipe(
      switchMap(({ query, offset }) => this.audit.getEntries({ ...query, limit: PAGE, offset }).pipe(
        map((page) => ({ page, offset })),
        catchError((error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(error.error?.message ?? "The log didn't load. Try again.");
          return EMPTY;
        }),
      )),
      takeUntilDestroyed(),
    ).subscribe(({ page, offset }) => {
      this.loading.set(false);
      this.total.set(page.total);
      this.entries.update((entries) => (offset ? [...entries, ...page.entries] : page.entries));
    });
    // A profile's History link opens the log on that person.
    effect(() => {
      const id = this.employeeId();
      if (id) this.person.set(id);
    });
    // Any filter change starts the list again from the newest entry.
    effect(() => {
      const query = this.query();
      untracked(() => this.load(query, 0));
    });
  }

  private load(query: AuditQuery, offset: number) {
    this.loading.set(true);
    this.error.set('');
    this.loads.next({ query, offset });
  }

  type(value: string) {
    this.typed.set(value);
    this.typing.next(value);
  }

  loadMore() {
    this.load(this.query(), this.entries().length);
  }

  clear() {
    this.type('');
    this.q.set('');
    this.entity.set('');
    this.action.set('');
    this.person.set('');
    this.from.set('');
    this.to.set('');
  }

  entityLabel(entity: string) {
    return AUDIT_ENTITY_LABELS[entity] ?? entity;
  }

  when(at: string) {
    return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /** The entries loaded so far, for a spreadsheet. */
  exportCsv() {
    const header = ['When', 'Who', 'Email', 'Role', 'Action', 'Kind', 'Record', 'Person', 'Summary', 'Changes'];
    const rows = this.entries().map((e) => [
      e.at, e.actor, e.actorEmail ?? '', e.actorRole ?? '', e.action, this.entityLabel(e.entity), e.entityId ? String(e.entityId) : '',
      e.employeeId ? String(e.employeeId) : '', e.summary,
      (e.changes ?? []).map((c) => `${c.field}: ${c.from ?? '—'} → ${c.to ?? '—'}`).join('; '),
    ].map(csvCell).join(','));
    const url = URL.createObjectURL(new Blob([[header.join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'acme-audit-log.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
}
