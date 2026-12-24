import { describe, expect, it } from 'vitest';

import { buildStudyModel } from './study-model';
import {
  canReset,
  diagnosticsOf,
  inheritedText,
  isExplicit,
  isSourceOnly,
  lockedValue,
  otherTargetDiagnostics,
  rangeProblem,
  rangeProblems,
  sourceLineOf,
  sourceOnlyKeys,
  targetSummary,
} from './target-fields';
import { writeTarget } from './target-edits';

const DOC = `{
  // kept
  "schemaVersion": 1,
  "target": { "type": "longBarrierFirst", "horizonBars": 24 }
}`;

describe('Build › Target fields (ported from the Study tab form, 2026-12-23)', () => {
  it('reads explicit vs inherited from the staged target and the schema defaults', () => {
    expect(isExplicit({ type: 'longBarrierFirst', horizonBars: 24 }, 'horizonBars')).toBe(true);
    expect(isExplicit({ type: 'longBarrierFirst', atrPeriod: null }, 'atrPeriod')).toBe(false);
    expect(inheritedText('atrPeriod')).toBe('14');
    expect(inheritedText('returnAtr')).toBe('none');
    expect(canReset('horizonBars')).toBe(true);
    expect(canReset('entry')).toBe(false);
  });

  it('applies the schema ranges', () => {
    expect(rangeProblem({ type: 'x', horizonBars: 0 }, 'horizonBars')).toMatch(/at least 1/);
    expect(rangeProblem({ type: 'x', profitAtr: 0 }, 'profitAtr')).toMatch(/above 0/);
    expect(rangeProblem({ type: 'x', atrPeriod: 2.5 }, 'atrPeriod')).toMatch(/whole number/);
    expect(rangeProblem({ type: 'x', horizonBars: null }, 'horizonBars')).toBeNull();
    expect(rangeProblems({ type: 'x', horizonBars: 2001, stopAtr: 51 })).toHaveLength(2);
  });

  it('places the engine’s diagnostics at their member and keeps the rest apart', () => {
    const d = [
      { severity: 'Error', code: 'a', message: 'h', path: '$.target.horizonBars' },
      { severity: 'Warning', code: 'b', message: 'cm', path: '$.target.classMap.1' },
      { severity: 'Info', code: 'c', message: 't', path: '$.target' },
      { severity: 'Error', code: 'd', message: 'l', path: '$.learners[0]' },
    ] as never[];
    expect(diagnosticsOf(d, 'horizonBars').map((x: { message: string }) => x.message)).toEqual([
      'h',
    ]);
    expect(
      otherTargetDiagnostics(d, ['type', 'horizonBars']).map((x: { message: string }) => x.message),
    ).toEqual(['cm', 't']);
  });

  it('marks a member the form cannot show as source-only and the writer leaves it as written', () => {
    const text = DOC.replace('"horizonBars": 24', '"horizonBars": "24"');
    const m = buildStudyModel(text);
    expect(isSourceOnly(m, 'horizonBars')).toBe(true);
    expect([...sourceOnlyKeys(m)]).toEqual(['horizonBars']);
    expect(sourceLineOf(m, 'horizonBars')).toBe(4);
    const out = writeTarget(text, { type: 'longBarrierFirst', atrPeriod: 20 }, sourceOnlyKeys(m));
    expect(out).toContain('"horizonBars": "24"');
    expect(out).toContain('"atrPeriod": 20');
    expect(out).toContain('// kept');
  });

  it('shows the fixed members and the Study tab summary from the document', () => {
    const m = buildStudyModel(DOC);
    expect(lockedValue(m, 'entry')).toBe('nextOpen');
    expect(lockedValue(m, 'timeout')).toBe('negative');
    const rows = targetSummary(m);
    const h = rows.find((r) => r.key === 'horizonBars')!;
    expect(h).toMatchObject({
      label: 'Horizon (bars)',
      value: '24',
      explicit: true,
      sourceOnly: false,
    });
    expect(rows.find((r) => r.key === 'atrPeriod')).toMatchObject({ value: '14', explicit: false });
    // Forward-return-only members do not apply to a barrier target.
    expect(rows.some((r) => r.key === 'returnAtr')).toBe(false);
  });
});
