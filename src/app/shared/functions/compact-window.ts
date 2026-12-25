import { DestroyRef, Signal, inject, signal } from '@angular/core';

/**
 * True below 640px, the design system's compact window: tables become lists
 * there. For the few places where the markup differs; anything CSS can do
 * alone belongs in a media query.
 */
export function compactWindow(): Signal<boolean> {
  const query = matchMedia('(max-width: 639.98px)');
  const compact = signal(query.matches);
  const update = () => compact.set(query.matches);
  query.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', update));
  return compact;
}
