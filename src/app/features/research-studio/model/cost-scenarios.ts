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
  /** The replay's decision threshold (`ReplayResult.threshold`: the study's decision / value threshold). */
  threshold: number | null;
  /** Decisions the replay could trade (`model.opportunities`) and what taking every one traded (`takeAll.trades`). */
  opportunities: number | null;
  takeAllTrades: number | null;
  baseNetRPerTrade: number | null;
  createdAtUtc: string;
  createdBy: string;
  /** The document key the threshold comes from (`decisionThreshold` / `valueThreshold`); null on old answers. */
  thresholdKind: string | null;
  /** The engine's reason when NO trial of this replay traded (`CostScenarioReplayDto.noTradesReason`). */
  replayNoTradesReason: string | null;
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
        // The engine's figures (review fix 2026-12-16); the stored replay's for old answers.
        trades: t.trades ?? t.replay?.model?.trades ?? 0,
        threshold: t.threshold ?? r.threshold ?? t.replay?.threshold ?? null,
        opportunities: t.opportunities ?? t.replay?.model?.opportunities ?? null,
        takeAllTrades: t.takeAllTrades ?? t.replay?.takeAll?.trades ?? null,
        baseNetRPerTrade: t.replay?.model ? t.replay.model.netRPerTrade : null,
        createdAtUtc: r.createdAtUtc,
        createdBy: r.createdBy,
        thresholdKind: r.thresholdKind ?? null,
        replayNoTradesReason: r.noTradesReason ?? null,
      });
  return out;
}

/**
 * Why a replay row shows 0.00 R everywhere: a scenario only re-prices TRADES, so a trial whose stored scores never
 * reached the decision threshold has nothing to cost (review 2026-12-16: a table of zeros with no hint). Null when
 * the row has trades (its numbers speak for themselves). Read from the replay DTO only: the repriced/dropped row
 * counts, the threshold and the take-all policy's trades; the scores' maximum is not in the DTO, so it is not claimed.
 */
export function zeroTradeReason(r: ScenarioRow): string | null {
  if (r.trades > 0) return null;
  // The engine says why when no trial of the replay traded: its words, plus where the threshold is set.
  if (r.replayNoTradesReason) {
    const takeAll =
      r.takeAllTrades != null && r.takeAllTrades > 0
        ? ` Taking every opportunity would have traded ${r.takeAllTrades} time${r.takeAllTrades === 1 ? '' : 's'}.`
        : '';
    const where =
      r.repriced > 0 && r.thresholdKind
        ? ` Lower evaluation.${r.thresholdKind} or choose another trial.`
        : '';
    return `${r.replayNoTradesReason}${takeAll}${where}`;
  }
  if (r.rows === 0) return 'The trial stored no out-of-sample predictions: nothing to replay.';
  if (r.repriced === 0)
    return `None of the ${r.rows} decisions could be re-priced under this scenario (${r.dropped} dropped: censored or cost unavailable) — no trades to cost.`;
  const at = r.threshold != null ? ` ${r.threshold}` : '';
  const takeAll =
    r.takeAllTrades != null && r.takeAllTrades > 0
      ? ` Taking every opportunity would have traded ${r.takeAllTrades} time${r.takeAllTrades === 1 ? '' : 's'}.`
      : '';
  const key = r.thresholdKind
    ? `evaluation.${r.thresholdKind}`
    : 'evaluation.decisionThreshold; valueThreshold for a value task';
  return `No decision reached the threshold${at} — no trades to cost, so base and scenario net R are both 0.${takeAll} Lower the threshold (${key}) or choose another trial.`;
}

/**
 * One line per replay from the engine's summary (review fix): trades over every trial of the replay, of how many decisions,
 * at which threshold. Null on old answers (no summary fields).
 */
export function replaySummaryText(r: CostScenarioReplay): string | null {
  if (r.trades == null && r.opportunities == null) return null;
  const at = r.threshold != null ? ` at ${r.thresholdKind ?? 'threshold'} ${r.threshold}` : '';
  return `${r.trades ?? 0} trade(s) of ${r.opportunities ?? 0} repriced decision(s)${at}.`;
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
