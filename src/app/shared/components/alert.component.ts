import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { StatusIconComponent, StatusVariant } from './status-icon.component';

/** The ACME alert: a tinted panel with its status glyph, a title in ink, then whatever is put inside. */
@Component({
  selector: 'app-alert',
  template: `
    <div [class]="'acme-alert acme-alert--' + variant()" [attr.role]="variant() === 'danger' ? 'alert' : 'status'">
      <span class="acme-alert__icon"><app-status-icon [variant]="variant()" /></span>
      <div class="body">
        <p class="acme-alert__title">{{ heading() }}</p>
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    :host { display: block; }
    .body { flex: 1; min-width: 0; }
  `,
  imports: [StatusIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlertComponent {
  variant = input<StatusVariant>('info');
  heading = input.required<string>();
}
