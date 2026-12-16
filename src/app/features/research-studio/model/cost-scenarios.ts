/**
 * W3 cost-scenario replay results (engine `Core/CostScenarioReplay.cs`): stored scores, outcomes re-walked on the same
 * bars with the scenario costs, NO refit. A replay of a run whose data changed since is refused (`data.corrected`):
 * an as-traded replay never sees a revision. Pure helpers for the results table.
 */
import type { CostScenarioReplay, StudyCostScenario } from '../types/data.types';

export interface ScenarioRow {
  replayId: number;
  scenarioId: string;
  trialKey: string;
  key: string;
  rows: number;
  repriced: number;
  dropped: number;
  baseNetR: number;
  scenarioNetR: number;
  deltaNetR: number;
  trades: number;
  baseNetRPerTrade: number | null;
  createdAtUtc: string;
  createdBy: string;
}

/** One table row per (replay, trial): base vs scenario net R, the repriced and dropped rows. */
export function scenarioRows(replays: readonly CostScenarioReplay[]): ScenarioRow[] {
  const out: ScenarioRow[] = [];
  for (const r of replays)
    for (const t of r.result?.trials ?? [])
      out.push({
        replayId: r.id,
        scenarioId: r.scenarioId,
        trialKey: t.trialKey,
        key: t.key,
        rows: t.rows,
        repriced: t.repriced,
        dropped: t.dropped,
        baseNetR: t.baseNetR,
        scenarioNetR: t.scenarioNetR,
        deltaNetR: t.scenarioNetR - t.baseNetR,
        trades: t.replay?.model?.trades ?? 0,
        baseNetRPerTrade: t.replay?.model ? t.replay.model.netRPerTrade : null,
        createdAtUtc: r.createdAtUtc,
        createdBy: r.createdBy,
      });
  return out;
}

/** "spread 2 pips · slippage 0.5 · financing ×2" */
export function scenarioText(s: StudyCostScenario | null | undefined): string {
  if (!s) return '—';
  const parts: string[] = [];
  if (s.spreadPips != null) parts.push(`spread ${s.spreadPips} pips`);
  if (s.slippagePips != null) parts.push(`slippage ${s.slippagePips} pips`);
  if (s.commissionPips != null) parts.push(`commission ${s.commissionPips} pips`);
  if (s.financingMultiplier != null) parts.push(`financing ×${s.financingMultiplier}`);
  return parts.join(' · ') || 'no change';
}

/** True when the refusal is the engine's "data changed since the run" answer. */
export function isDataCorrected(
  code: string | null | undefined,
  message: string | null | undefined,
): boolean {
  return code === 'data.corrected' || /data\.corrected/.test(message ?? '');
}

/** Scenarios to send: drops nulls the engine treats as "unchanged" so the request carries only what the person set. */
export function scenarioPayload(items: readonly StudyCostScenario[]): StudyCostScenario[] {
  return items.map((s) => {
    const v: StudyCostScenario = { id: s.id };
    if (s.spreadPips != null) v.spreadPips = s.spreadPips;
    if (s.slippagePips != null) v.slippagePips = s.slippagePips;
    if (s.commissionPips != null) v.commissionPips = s.commissionPips;
    if (s.financingMultiplier != null) v.financingMultiplier = s.financingMultiplier;
    return v;
  });
}
