import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Survey } from 'src/app/infrastructure/types/survey';
import { SurveyService } from 'src/app/services/survey.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { PeopleSectionsComponent } from 'src/app/shared/components/people-sections.component';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { offsetDate } from 'src/app/shared/functions/journeys';
import { PULSE_TEMPLATE } from 'src/app/shared/functions/surveys';

@Component({
  selector: 'app-surveys',
  template: `
    <div class="page">
      <app-people-sections />
      <div class="page-header">
        <div>
          <h1>Surveys</h1>
          <p>Anonymous: answers are only ever shown as totals, and never for a group of fewer than three people.</p>
        </div>
        @if (canManage()) {
          <div class="page-actions">
            <button class="btn btn-primary" type="button" [disabled]="busy()" (click)="create()">New pulse survey</button>
          </div>
        }
      </div>

      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }

      @if (data.hasValue()) {
        @for (group of groups(); track group.status) {
          @if (group.surveys.length) {
            <section class="card flush" [attr.aria-labelledby]="'group-' + group.status">
              <div class="card-header"><h2 [id]="'group-' + group.status">{{ group.label }}</h2></div>
              <ul class="surveys" role="list">
                @for (survey of group.surveys; track survey.id) {
                  <li>
                    <div class="what">
                      <a [routerLink]="['/surveys', survey.id]">{{ survey.title }}</a>
                      <span class="muted small">{{ note(survey) }}</span>
                    </div>
                    @if (canManage() && survey.status !== 'Draft') {
                      <div class="rate">
                        <app-progress-meter [value]="rate(survey)" [label]="survey.title + ' response rate'" />
                        <span class="muted small">{{ survey.responseCount }} of {{ survey.eligible }} answered</span>
                      </div>
                    }
                    @if (survey.status === 'Open' && !survey.responded && !canManage()) {
                      <a class="btn btn-sm btn-primary" [routerLink]="['/surveys', survey.id]">Answer<span class="visually-hidden"> {{ survey.title }}</span></a>
                    } @else if (survey.status === 'Open' && survey.responded) {
                      <span class="badge badge-good">Answered</span>
                    } @else if (survey.status === 'Closed') {
                      <a class="btn btn-sm" [routerLink]="['/surveys', survey.id]">Results<span class="visually-hidden"> of {{ survey.title }}</span></a>
                    }
                  </li>
                }
              </ul>
            </section>
          }
        }
        @if (!data.value().length) {
          <p class="empty-state">No surveys yet.</p>
        }
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Surveys didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading surveys…</p>
      }
    </div>
  `,
  styles: `
    .surveys { list-style: none; margin: 0; padding: 0; }
    .surveys li {
      display: flex; align-items: center; gap: var(--acme-space-4); flex-wrap: wrap;
      padding: var(--acme-space-3) var(--acme-space-5); border-top: 1px solid var(--acme-color-border);
    }
    .what { display: grid; flex: 1 1 16rem; min-width: 0; }
    .what a { font-weight: 600; color: var(--acme-color-text); text-decoration: none; }
    .what a:hover { color: var(--acme-color-link); text-decoration: underline; }
    .rate { display: grid; gap: 2px; flex: 0 1 14rem; }
  `,
  imports: [RouterLink, PeopleSectionsComponent, ProgressMeterComponent],
})
export class SurveysComponent {
  private readonly surveys = inject(SurveyService);
  private readonly router = inject(Router);
  readonly canManage = inject(PermissionsService).can('ManageSurveys');
  private readonly today = toIsoDate(new Date());

  readonly data = rxResource({ stream: () => this.surveys.getSurveys() });

  readonly groups = computed(() => {
    const all = this.data.hasValue() ? this.data.value() : [];
    const by = (status: Survey['status']) => all.filter((s) => s.status === status);
    return [
      { status: 'Open', label: 'Open now', surveys: by('Open') },
      { status: 'Draft', label: 'Drafts', surveys: by('Draft') },
      { status: 'Closed', label: 'Closed', surveys: [...by('Closed')].sort((a, b) => b.closesAt.localeCompare(a.closesAt)) },
    ];
  });

  rate(survey: Survey) {
    return survey.eligible ? ((survey.responseCount ?? 0) / survey.eligible) * 100 : 0;
  }

  note(survey: Survey) {
    const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const who = survey.audience === 'Everyone' ? 'Everyone' : survey.audience;
    const count = `${survey.questions.length} questions`;
    if (survey.status === 'Draft') return `${who} · ${count} · not open yet`;
    if (survey.status === 'Open') return `${who} · ${count} · closes ${day(survey.closesAt)}`;
    return `${who} · closed ${day(survey.closedAt ?? survey.closesAt)}`;
  }

  readonly busy = signal(false);
  readonly error = signal('');

  /** A draft from the pulse template, ready to edit. */
  create() {
    this.busy.set(true);
    this.error.set('');
    const quarter = Math.floor(new Date().getMonth() / 3) + 1;
    this.surveys.create({
      title: `Q${quarter} engagement pulse`,
      description: 'Ten questions, about five minutes. Anonymous.',
      questions: PULSE_TEMPLATE.map((q) => ({ ...q })),
      audience: 'Everyone',
      closesAt: offsetDate(this.today, 14),
    }).subscribe({
      next: (survey) => {
        this.busy.set(false);
        this.router.navigate(['/surveys', survey.id]);
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "The survey wasn't created. Try again.");
      },
    });
  }
}
