import { Component, Input, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HiringService } from 'src/app/services/hiring.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { parseIso } from 'src/app/shared/functions/dates';
import { checksDone, preStartChecks } from 'src/app/shared/functions/hiring';
import { CandidateWorkflow } from '../candidate-workflow';

@Component({
  selector: 'app-onboarding-preparation',
  template: `
    <section class="card stage">
      <h2>Onboarding preparation</h2>
      @if (workflow.candidate(); as candidate) {
        @if (candidate.employeeId) {
          <p class="alert alert-info">
            {{ candidate.firstName }} is in People, and their onboarding checklist is under way.
            <a [routerLink]="['/employees/details', candidate.employeeId]">View their employee profile</a>
          </p>
        } @else {
          <p class="muted">
            {{ candidate.firstName }} accepted the offer{{ starts() ? ' and starts on ' + starts() : '' }}.
            These have to be on file before day one.
          </p>
          <fieldset>
            <legend>Pre-start checks</legend>
            @for (name of checks(); track name) {
              <label class="check">
                <input type="checkbox" [checked]="!!candidate.checks?.[name]" [disabled]="workflow.saving()"
                  (change)="tick(name, $any($event.target).checked)" />
                <span>
                  {{ name }}
                  @if (candidate.checks?.[name]; as stamp) { <span class="muted">· {{ stamp.doneBy }}, {{ day(stamp.doneAt) }}</span> }
                </span>
              </label>
            }
          </fieldset>
          <div class="stage-actions">
            <button class="btn btn-ghost" type="button" [disabled]="workflow.saving()" (click)="workflow.save({ status: 'Rejected' })">They pulled out</button>
            @if (canCreateEmployee()) {
              <button class="btn btn-primary" type="button" [disabled]="workflow.saving() || !allDone()" (click)="workflow.hire()">Add to People</button>
            }
          </div>
          @if (!canCreateEmployee()) {
            <p class="muted small">When the checks are done, a recruiter or HR administrator adds {{ candidate.firstName }} to People.</p>
          } @else if (!allDone()) {
            <p class="muted small">Finish the checks to add {{ candidate.firstName }} to People on the terms of the offer.</p>
          }
        }
      }
    </section>
  `,
  styleUrl: './stage.css',
  imports: [RouterLink],
})
export class OnboardingPreparationComponent {
  @Input() candidateId!: number;
  readonly workflow = inject(CandidateWorkflow);
  private readonly hiring = inject(HiringService);
  /** Hiring managers prepare onboarding; adding someone to People is for recruiters and HR. */
  canCreateEmployee = inject(PermissionsService).can('CreateEmployee');

  readonly checks = computed(() => preStartChecks(this.workflow.candidate()?.employmentType));
  readonly allDone = computed(() => {
    const candidate = this.workflow.candidate();
    return !!candidate && checksDone(candidate, candidate.employmentType);
  });

  private readonly offers = rxResource({
    params: () => (this.workflow.candidate()?.employeeId ? undefined : this.workflow.candidate()?.id),
    stream: ({ params: id }) => this.hiring.getOffers(id),
  });
  readonly starts = computed(() => {
    const offer = this.offers.hasValue() ? this.offers.value().find((o) => o.status === 'Accepted') : undefined;
    return offer ? this.day(offer.startDate) : '';
  });

  tick(name: string, done: boolean) {
    this.workflow.setChecks({ [name]: done });
  }

  day(date: string) {
    return parseIso(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
}
