/** Age is in logical bars, so a market close is not several days of fading. The
 * caller cuts future marks before drawing and passes the replay head when active. */
export function ageAlpha(age: number, event = false): number {
  if (event) return age > 200 ? 0.5 : 1;
  if (age <= 50) return 1;
  if (age >= 500) return 0.35;
  return 1 - ((age - 50) / 450) * 0.65;
}

export interface FadeContext {
  readonly enabled: boolean;
  readonly head: number;
  readonly opacity: number;
  readonly selected?: string;
  readonly hovered?: string;
  readonly focused?: string;
  readonly linked?: ReadonlySet<string>;
}

export function markAlpha(
  mark: { readonly id: string; readonly open: boolean; readonly kind: string },
  index: number,
  context: FadeContext,
): number {
  if (
    !context.enabled ||
    mark.open ||
    mark.id === context.selected ||
    mark.id === context.hovered ||
    mark.id === context.focused ||
    context.linked?.has(mark.id)
  )
    return context.opacity;
  return context.opacity * ageAlpha(context.head - index, mark.kind === 'event');
}
