import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import type { AccessSubject } from '@core/auth/route-access';
import { structuralEqual } from '@core/signals/structural-equal';
import { inspectorLinks, type InspectorLink } from './trade-inspector-links';
import type { TradeEvidence, TradeInspectorSubject } from './trade-inspector.types';

/** A rendered anchor can outlive the page's selection or an evidence reply.
 * Rebuild the destination including the historical instant on activation. */
export function currentInspectorLink(
  shown: InspectorLink,
  subject: TradeInspectorSubject,
  selected: TradeInspectorSubject | null,
  evidence: TradeEvidence,
  who: AccessSubject,
): boolean {
  return (
    !!shown.url &&
    selected === subject &&
    inspectorLinks(subject, evidence, who).some(
      (next) =>
        next.id === shown.id &&
        next.url === shown.url &&
        structuralEqual(next.queryParams, shown.queryParams),
    )
  );
}

/** Capture before RouterLink's click listener and native new-tab actions. */
export function guardInspectorLink(anchor: HTMLAnchorElement, current: () => boolean): () => void {
  const listeners = new AbortController();
  const check = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key !== 'Enter') return;
    if (current()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const name of ['click', 'auxclick', 'contextmenu', 'dragstart', 'keydown'])
    anchor.addEventListener(name, check, { capture: true, signal: listeners.signal });
  return () => {
    listeners.abort();
    anchor.removeAttribute('href');
  };
}

@Directive({ selector: 'a[appInspectorLink]' })
export class InspectorLinkGuard {
  readonly appInspectorLink = input.required<() => boolean>();

  constructor() {
    const anchor = inject<ElementRef<HTMLAnchorElement>>(ElementRef).nativeElement;
    inject(DestroyRef).onDestroy(guardInspectorLink(anchor, () => this.appInspectorLink()()));
  }
}
