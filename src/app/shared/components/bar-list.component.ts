import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export type BarListItem = { label: string; value: number; link?: string | unknown[]; query?: Record<string, string>; /** The one bar the chart is about. */ highlight?: boolean };

/**
 * Single-series horizontal bar chart. Every bar carries its value label, so the
 * list doubles as the table view and needs no legend.
 */
@Component({
  selector: 'app-bar-list',
  template: `
    <ul class="bars" [attr.aria-label]="label()">
      @for (item of items(); track item.label) {
        <li [class.is-highlight]="item.highlight" [title]="item.label + ': ' + item.value + unit()">
          @if (item.link) {
            <a class="label" [routerLink]="item.link" [queryParams]="item.query">{{ item.label }}</a>
          } @else {
            <span class="label">{{ item.label }}</span>
          }
          <span class="track">
            <span class="bar" [style.--share]="item.value / max()"></span>
            <span class="value">{{ item.value }}{{ unit() }}</span>
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .bars {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: fit-content(220px) minmax(0, 1fr);
      gap: var(--acme-space-2) var(--acme-space-4);
    }
    li {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      align-items: center;
      padding: var(--acme-space-1) 0;
    }
    .label {
      font-size: var(--acme-text-sm);
      color: var(--acme-color-text);
      text-decoration: none;
    }
    a.label:hover { color: var(--acme-color-link); text-decoration: underline; }
    .track {
      display: flex;
      align-items: center;
      gap: var(--acme-space-2);
      min-height: 20px;
    }
    /* Graphite carries the data; Blue is reserved for the one takeaway. A full
       bar stops short of the end by the width of its value ("100%"). */
    .bar {
      flex: none;
      width: calc((100% - 3.25rem) * var(--share));
      min-width: 2px;
      height: 12px;
      border-radius: 0 var(--acme-radius-sm) var(--acme-radius-sm) 0;
      background: var(--acme-color-data);
    }
    .is-highlight .bar { background: var(--acme-color-data-highlight); }
    .is-highlight .label,
    .is-highlight .value { font-weight: 600; }
    .value {
      font-size: var(--acme-text-sm);
      font-variant-numeric: tabular-nums;
      color: var(--acme-color-text);
    }
    /* Too narrow for two columns: each label goes above its bar. */
    @container (max-width: 26rem) {
      .bars { grid-template-columns: minmax(0, 1fr); }
      li { grid-template-columns: minmax(0, 1fr); padding: 0; }
    }
  `,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BarListComponent {
  items = input.required<BarListItem[]>();
  label = input('');
  /** Appended to each value label, e.g. '%'. */
  unit = input('');
  /** Fixed top of the scale (e.g. 100 for percentages); defaults to the largest value. */
  scaleMax = input<number | undefined>(undefined);
  max = computed(() => this.scaleMax() ?? Math.max(1, ...this.items().map((item) => item.value)));
}
