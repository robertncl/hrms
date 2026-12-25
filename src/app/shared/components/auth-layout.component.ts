import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { WordmarkComponent } from './wordmark.component';

/**
 * Split layout for the signed-out pages: the form on the left, and beside it
 * either what the page puts in its `[aside]` slot (with `hasAside` set), or a
 * dark Graphite panel carrying the product promise over a photograph.
 *
 * That panel is the one dark surface in a light-only system, so nothing on it
 * keys off a light-page token: its text is pinned to Graphite 0 and 300, the
 * colours the system's dark deck bookends use on Graphite 950.
 */
@Component({
  selector: 'app-auth-layout',
  template: `
    <div class="auth">
      <main class="form-side">
        <app-wordmark />
        <div class="form-body">
          <div>
            <h1>{{ heading() }}</h1>
            @if (subheading()) {
              <p>{{ subheading() }}</p>
            }
          </div>
          <ng-content />
        </div>
        <span class="legal">&copy; ACME Corp. Since 1949, and still not liable for the anvils.</span>
      </main>

      @if (hasAside()) {
        <aside class="aside"><div><ng-content select="[aside]" /></div></aside>
      } @else {
        <aside class="promo">
          <img src="assets/images/golden-gate-bridge.jpg" alt="" />
          <div class="promo-body">
            <span class="promo-kicker">ACME People</span>
            <p>{{ promo() }}</p>
          </div>
        </aside>
      }
    </div>
  `,
  styles: `
    .auth {
      min-height: 100dvh;
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: var(--acme-color-canvas);
    }

    .form-side {
      display: flex;
      flex-direction: column;
      /* Keeps the brand, form and legal line apart when the form is taller
         than the screen and the auto margins below collapse to nothing. */
      gap: var(--acme-space-8);
      padding: var(--acme-space-8) var(--acme-gutter);
    }

    .form-body {
      margin: auto;
      width: 100%;
      max-width: 384px;
      display: grid;
      gap: var(--acme-space-6);
    }
    .form-body h1 { margin: 0; font-size: var(--acme-text-4xl); }
    .form-body > div > p {
      margin-top: var(--acme-space-2);
      font-size: var(--acme-text-md);
      color: var(--acme-color-text-muted);
    }

    .legal { font-size: var(--acme-text-xs); color: var(--acme-color-text-subtle); }

    .aside {
      display: grid;
      align-content: center;
      justify-content: center;
      grid-template-columns: minmax(0, 480px);
      padding: var(--acme-space-8) var(--acme-gutter);
      border-inline-start: 1px solid var(--acme-color-border);
      background: var(--acme-color-surface);
    }

    .promo {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      padding: var(--acme-space-16);
      overflow: hidden;
      background: var(--acme-gray-950);
      color: var(--acme-gray-0);
    }
    .promo img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0.45;
    }

    /* The photograph alone cannot guarantee contrast for the kicker and
       headline, and AA is a design-system non-negotiable. A flat scrim (the
       system has no gradients) darkens it evenly. */
    .promo::after {
      content: '';
      position: absolute;
      inset: 0;
      background: var(--acme-color-scrim);
    }

    .promo-body { position: relative; z-index: 1; max-width: 460px; }
    .promo-kicker {
      display: block;
      margin-bottom: var(--acme-space-3);
      font: 500 var(--acme-text-sm) / 1.2 var(--acme-font-sans);
      /* Pinned: light-page tokens would fail contrast on this dark panel. */
      color: var(--acme-gray-300);
    }
    .promo-body p {
      margin: 0;
      font: 600 var(--acme-text-3xl) / 1.25 var(--acme-font-display);
      letter-spacing: var(--acme-tracking-tight);
    }

    @media (max-width: 960px) {
      .auth { grid-template-columns: minmax(0, 1fr); }
      .aside { border-inline-start: 0; border-block-start: 1px solid var(--acme-color-border); }
      /* The promo is reassurance, not content — it goes last on a phone. */
      .promo { padding: var(--acme-space-8) var(--acme-gutter); min-height: 14rem; }
      .promo-body p { font-size: var(--acme-text-xl); }
    }
  `,
  imports: [WordmarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLayoutComponent {
  heading = input.required<string>();
  subheading = input('');
  /** Set when the page fills the `[aside]` slot, which then replaces the photograph. */
  hasAside = input(false);
  promo = input(
    'Every request, interview and course in one place — so Mondays start with decisions, not digging.',
  );
}
