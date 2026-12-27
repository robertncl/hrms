import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { DEPARTMENTS } from 'src/app/infrastructure/types/employee';
import { ANONYMITY_THRESHOLD, QUESTION_KINDS, QuestionKind, Survey, SurveyAnswers, SurveyQuestion, SurveyResults } from 'src/app/infrastructure/types/survey';
import { SurveyDraft, SurveyService } from 'src/app/services/survey.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { ProgressMeterComponent } from 'src/app/shared/components/progress-meter.component';
import { SCALE_LABELS, answersProblem, surveyProblem } from 'src/app/shared/functions/surveys';

const KIND_LABELS: Record<QuestionKind, string> = { scale: 'Agree 1–5', enps: 'Recommend 0–10', text: 'Comment' };

@Component({
  selector: 'app-survey',
  template: `
    <div class="page narrow">
      @if (data.hasValue()) {
        @let survey = data.value().survey;
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a routerLink="/surveys">Surveys</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{{ survey.title }}</span>
        </nav>
        <div class="page-header">
          <div>
            <h1>{{ survey.title }}</h1>
            <p>{{ survey.description || 'Anonymous survey.' }}</p>
          </div>
          @if (canManage() && survey.status === 'Open') {
            <div class="page-actions">
              <button class="btn" type="button" [disabled]="busy()" (click)="setStatus('Closed')">Close now</button>
            </div>
          }
        </div>

        @if (error()) {
          <p class="alert alert-error" role="alert">{{ error() }}</p>
        }
        @if (saved()) {
          <p class="alert alert-info" role="status">{{ saved() }}</p>
        }

        @if (survey.status === 'Draft' && canManage()) {
          <!-- ---------- Editing a draft (HR) ---------- -->
          <section class="card" aria-labelledby="edit-title">
            <h2 id="edit-title">Draft</h2>
            <div class="form-grid">
              <div class="field span-all">
                <label for="survey-title">Title</label>
                <input id="survey-title" type="text" maxlength="100" [value]="draft().title" (input)="patch({ title: value($event) })" />
              </div>
              <div class="field span-all">
                <label for="survey-description">Introduction <span class="acme-label__optional">(optional)</span></label>
                <textarea id="survey-description" rows="2" maxlength="1000" [value]="draft().description ?? ''"
                  (input)="patch({ description: value($event) })"></textarea>
              </div>
              <div class="field">
                <label for="survey-audience">For</label>
                <select id="survey-audience" (change)="patch({ audience: $any(value($event)) })">
                  <option value="Everyone" [selected]="draft().audience === 'Everyone'">Everyone</option>
                  @for (d of departments; track d) {
                    <option [value]="d" [selected]="draft().audience === d">{{ d }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label for="survey-closes">Closes</label>
                <input id="survey-closes" type="date" [value]="draft().closesAt" (input)="patch({ closesAt: value($event) })" />
              </div>
            </div>

            <h3>Questions</h3>
            <ol class="questions">
              @for (q of draft().questions; track q.id; let i = $index) {
                <li>
                  <label class="visually-hidden" [for]="'q-text-' + i">Question {{ i + 1 }}</label>
                  <input [id]="'q-text-' + i" type="text" maxlength="200" [value]="q.text" (input)="setQuestion(i, { text: value($event) })" />
                  <label class="visually-hidden" [for]="'q-kind-' + i">Kind of answer for question {{ i + 1 }}</label>
                  <select [id]="'q-kind-' + i" (change)="setQuestion(i, { kind: $any(value($event)) })">
                    @for (k of kinds; track k) {
                      <option [value]="k" [selected]="q.kind === k">{{ kindLabels[k] }}</option>
                    }
                  </select>
                  <button class="btn btn-sm btn-ghost" type="button" (click)="removeQuestion(i)">
                    Remove<span class="visually-hidden"> question {{ i + 1 }}</span>
                  </button>
                </li>
              }
            </ol>
            <button class="btn btn-sm" type="button" (click)="addQuestion()">Add a question</button>
            @if (draftProblem(); as problem) {
              <p class="problem" role="status">{{ problem }}</p>
            }
            <div class="form-actions">
              <button class="btn btn-quiet-danger push-left" type="button" [disabled]="busy()" (click)="remove()">Delete draft</button>
              <button class="btn" type="button" [disabled]="busy() || !!draftProblem()" (click)="saveDraft()">Save draft</button>
              <button class="btn btn-primary" type="button" [disabled]="busy() || !!draftProblem()" (click)="saveDraft(true)">Open survey</button>
            </div>
          </section>
        } @else if (survey.status === 'Open' && !survey.responded && canAnswer()) {
          <!-- ---------- Answering ---------- -->
          <p class="alert alert-info">
            Anonymous: your answers are stored without your name and only ever shown as totals, never for fewer than {{ threshold }} people.
            Closes {{ day(survey.closesAt) }}.
          </p>
          <form class="answer" (submit)="$event.preventDefault(); submit()" novalidate>
            @for (q of survey.questions; track q.id; let i = $index) {
              @if (q.kind === 'text') {
                <div class="field">
                  <label [for]="'a-' + q.id">{{ i + 1 }}. {{ q.text }} <span class="acme-label__optional">(optional)</span></label>
                  <textarea [id]="'a-' + q.id" rows="3" maxlength="1000" [value]="answers()[q.id] ?? ''" (input)="answer(q.id, value($event))"></textarea>
                </div>
              } @else {
                <fieldset class="choice" [class.enps]="q.kind === 'enps'">
                  <legend>{{ i + 1 }}. {{ q.text }}</legend>
                  @for (option of options(q); track option.value) {
                    <label>
                      <input type="radio" [name]="'a-' + q.id" [value]="option.value" [checked]="answers()[q.id] === option.value"
                        (change)="answer(q.id, option.value)" />
                      <span>{{ option.label }}</span>
                    </label>
                  }
                  @if (q.kind === 'enps') {
                    <span class="ends muted small" aria-hidden="true"><span>Not at all likely</span><span>Extremely likely</span></span>
                  }
                </fieldset>
              }
            }
            @if (answerProblem(); as problem) {
              <p class="problem" role="status">{{ answered() ? problem : 'Answer each question with a score to send it. The comment is optional.' }}</p>
            }
            <div class="form-actions">
              <button class="btn btn-primary" type="submit" [disabled]="busy() || !!answerProblem()">Send anonymously</button>
            </div>
          </form>
        } @else if (survey.status === 'Open') {
          <section class="card">
            <p>
              @if (survey.responded) {
                Thanks: your answers are in. Results are shared once the survey closes on {{ day(survey.closesAt) }}.
              } @else {
                This survey is open until {{ day(survey.closesAt) }}.
              }
              {{ survey.responseCount }} of {{ survey.eligible }} people have answered so far.
            </p>
          </section>
        }

        <!-- ---------- Results ---------- -->
        @if (data.value().results; as results) {
          <section class="card" aria-labelledby="results-title">
            <div class="card-header">
              <h2 id="results-title">{{ survey.status === 'Open' ? 'Results so far' : 'Results' }}</h2>
              <span class="muted small">{{ results.responses }} of {{ results.eligible }} answered ({{ rate(results) }}%)</span>
            </div>
            @if (results.hidden) {
              <p class="empty-state">Results show once at least {{ threshold }} people have answered, so nobody's answers can be picked out.</p>
            } @else {
              @if (enpsOf(results); as e) {
                <div class="enps">
                  <div><span class="muted small">eNPS</span><strong>{{ e.score > 0 ? '+' : '' }}{{ e.score }}</strong></div>
                  <div><span class="muted small">Promoters (9–10)</span><strong>{{ e.promoters }}%</strong></div>
                  <div><span class="muted small">Passives (7–8)</span><strong>{{ e.passives }}%</strong></div>
                  <div><span class="muted small">Detractors (0–6)</span><strong>{{ e.detractors }}%</strong></div>
                </div>
              }
              <h3>Agreeing (4 or 5 out of 5)</h3>
              <ul class="statements" role="list">
                @for (item of favourable(results); track item.label) {
                  <li>
                    <span>{{ item.label }}</span>
                    <app-progress-meter [value]="item.value" [label]="item.label" />
                  </li>
                }
              </ul>

              @if (results.byDepartment.length) {
                <h3>By department</h3>
                <div class="table-wrap scroll" role="region" aria-label="Results by department" tabindex="0">
                  <table class="data-table">
                    <thead><tr><th scope="col">Department</th><th scope="col" class="num">Answers</th><th scope="col" class="num">Agreeing</th><th scope="col" class="num">eNPS</th></tr></thead>
                    <tbody>
                      @for (g of results.byDepartment; track g.department) {
                        <tr><th scope="row">{{ g.department }}</th><td class="num">{{ g.responses }}</td><td class="num">{{ g.favourable === undefined ? '—' : g.favourable + '%' }}</td><td class="num">{{ g.enps ?? '—' }}</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
              @if (results.hiddenGroups) {
                <p class="muted small left-out">{{ results.hiddenGroups }} {{ results.hiddenGroups === 1 ? 'department is' : 'departments are' }} left out so that no group of fewer than {{ threshold }} answers can be seen or worked out.</p>
              }
              @if (results.comments.length) {
                <h3>Comments</h3>
                <ul class="comments" role="list">
                  @for (comment of results.comments; track $index) {
                    <li>{{ comment }}</li>
                  }
                </ul>
              }
            }
          </section>
        }
      } @else if (data.error()) {
        <section class="card empty-state">
          <h1>Survey not found</h1>
          <p>It may not be open for you. <a routerLink="/surveys">Back to Surveys</a></p>
        </section>
      } @else {
        <p class="loading">Loading the survey…</p>
      }
    </div>
  `,
  styles: `
    h3 { margin: var(--acme-space-5) 0 var(--acme-space-3); font-size: var(--acme-text-md); }
    .questions { margin: 0 0 var(--acme-space-3); padding-inline-start: 1.5rem; display: grid; gap: var(--acme-space-2); }
    .questions li { display: flex; gap: var(--acme-space-2); align-items: center; flex-wrap: wrap; }
    .questions input { flex: 1 1 16rem; min-width: 0; }
    .problem { margin: var(--acme-space-2) 0 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
    .form-actions { display: flex; gap: var(--acme-space-2); justify-content: flex-end; flex-wrap: wrap; margin-top: var(--acme-space-4); }
    .push-left { margin-inline-end: auto; }
    .answer { display: grid; gap: var(--acme-space-5); }
    .choice { border: 0; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--acme-space-2) var(--acme-space-4); }
    .choice legend { font-weight: 600; margin-bottom: var(--acme-space-2); width: 100%; }
    .choice label { display: flex; align-items: center; gap: var(--acme-space-1); font-size: var(--acme-text-sm); }
    .choice.enps { gap: var(--acme-space-2); }
    .choice .ends { width: 100%; display: flex; justify-content: space-between; }
    .enps { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: var(--acme-space-4); }
    .enps div { display: grid; }
    .enps strong { font: 700 var(--acme-text-2xl) / 1.2 var(--acme-font-display); font-variant-numeric: tabular-nums; }
    .statements { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--acme-space-3); }
    .statements li { display: grid; gap: 2px; font-size: var(--acme-text-sm); }
    .left-out { margin: var(--acme-space-3) 0 0; }
    .comments { margin: 0; padding-inline-start: 1.25rem; display: grid; gap: var(--acme-space-2); }
  `,
  imports: [RouterLink, ProgressMeterComponent],
})
export class SurveyComponent {
  /** Route parameter. */
  id = input.required<string>();

  private readonly surveys = inject(SurveyService);
  private readonly router = inject(Router);
  private readonly access = inject(AccessScope);
  readonly canManage = inject(PermissionsService).can('ManageSurveys');
  readonly departments = DEPARTMENTS;
  readonly kinds = QUESTION_KINDS;
  readonly kindLabels = KIND_LABELS;
  readonly threshold = ANONYMITY_THRESHOLD;

  /** The survey, and its results when the viewer may see them (HR always; others once it closes). */
  readonly data = rxResource({
    params: () => Number(this.id()),
    stream: ({ params: id }) =>
      this.surveys.getSurvey(id).pipe(
        switchMap((survey) => {
          const mayRead = survey.status !== 'Draft' && (this.canManage() || survey.status === 'Closed');
          const results$: Observable<SurveyResults | null> = mayRead ? this.surveys.getResults(id).pipe(catchError(() => of(null))) : of(null);
          return forkJoin({ results: results$ }).pipe(map(({ results }) => ({ survey, results })));
        }),
      ),
  });

  private readonly survey = computed<Survey | undefined>(() => (this.data.hasValue() ? this.data.value().survey : undefined));
  /** Only people in the directory answer. */
  readonly canAnswer = computed(() => this.access.ownId() !== undefined);

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  day(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  }

  // ---------- Answering ----------

  readonly answers = signal<SurveyAnswers>({});
  readonly answered = computed(() => Object.keys(this.answers()).length > 0);
  readonly answerProblem = computed(() => (this.survey() ? answersProblem(this.survey()!.questions, this.answers()) : null));

  options(q: SurveyQuestion) {
    return q.kind === 'scale'
      ? SCALE_LABELS.map((label, i) => ({ value: i + 1, label }))
      : Array.from({ length: 11 }, (_, i) => ({ value: i, label: String(i) }));
  }

  answer(id: string, value: number | string) {
    this.answers.update((a) => {
      const next = { ...a };
      if (value === '') delete next[id];
      else next[id] = value;
      return next;
    });
  }

  submit() {
    const survey = this.survey();
    if (!survey || this.answerProblem()) return;
    this.run(this.surveys.respond(survey.id, this.answers()), 'Thanks: your answers are in, anonymously.');
  }

  // ---------- Editing a draft ----------

  readonly draft = linkedSignal<SurveyDraft>(() => {
    const s = this.survey();
    return s
      ? { title: s.title, description: s.description, questions: s.questions.map((q) => ({ ...q })), audience: s.audience, closesAt: s.closesAt }
      : { title: '', questions: [], audience: 'Everyone', closesAt: '' };
  });
  readonly draftProblem = computed(() => surveyProblem(this.draft()));

  patch(changes: Partial<SurveyDraft>) {
    this.draft.update((d) => ({ ...d, ...changes }));
  }

  setQuestion(index: number, changes: Partial<SurveyQuestion>) {
    this.draft.update((d) => ({ ...d, questions: d.questions.map((q, i) => (i === index ? { ...q, ...changes } : q)) }));
  }

  addQuestion() {
    this.draft.update((d) => {
      let n = d.questions.length + 1;
      while (d.questions.some((q) => q.id === `q${n}`)) n++;
      return { ...d, questions: [...d.questions, { id: `q${n}`, kind: 'scale', text: '' }] };
    });
  }

  removeQuestion(index: number) {
    this.draft.update((d) => ({ ...d, questions: d.questions.filter((_, i) => i !== index) }));
  }

  saveDraft(open = false) {
    const survey = this.survey();
    if (!survey || this.draftProblem()) return;
    const draft = this.draft();
    const changes = { ...draft, description: draft.description?.trim() || undefined, ...(open ? { status: 'Open' as const } : {}) };
    this.run(this.surveys.update(survey.id, changes), open ? 'The survey is open. It will show on everyone’s Home until they answer.' : 'Draft saved.');
  }

  setStatus(status: 'Closed') {
    const survey = this.survey();
    if (survey) this.run(this.surveys.update(survey.id, { status }), 'Closed. The results are now shared with everyone it was for.');
  }

  remove() {
    const survey = this.survey();
    if (!survey) return;
    this.busy.set(true);
    this.surveys.remove(survey.id).subscribe({
      next: () => this.router.navigate(['/surveys']),
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't delete. Try again.");
      },
    });
  }

  // ---------- Results ----------

  rate(results: SurveyResults) {
    return results.eligible ? Math.round((results.responses / results.eligible) * 100) : 0;
  }

  enpsOf(results: SurveyResults) {
    return results.questions.find((q) => q.kind === 'enps')?.enps;
  }

  favourable(results: SurveyResults) {
    return results.questions.filter((q) => q.kind === 'scale').map((q) => ({ label: q.text, value: q.favourable ?? 0 }));
  }

  // ---------- Shared ----------

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  private run(action: Observable<unknown>, done: string) {
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.saved.set(done);
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }
}
