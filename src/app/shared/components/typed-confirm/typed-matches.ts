/**
 * True when what was typed is exactly the word asked for (surrounding spaces ignored, case kept). Pure, no Angular: the
 * one rule behind `app-typed-confirm`, re-exported by the Research and Portfolio Intelligence logic modules.
 */
export function typedMatches(typed: string | null | undefined, expected: string): boolean {
  return (typed ?? '').trim() === expected;
}
