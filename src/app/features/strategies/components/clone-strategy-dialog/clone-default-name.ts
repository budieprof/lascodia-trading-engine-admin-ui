/** A clone's default name: the source name without the engine-reserved `Auto-` prefix, plus " (copy)". */
export function cloneDefaultName(name: string | null | undefined): string {
  const base = (name ?? '').replace(/^\s*auto-/i, '').trim();
  return `${base || 'Strategy'} (copy)`;
}
