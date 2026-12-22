/**
 * Model bindings as the redesigned pages read them (research kit, console redesign 2026-12-22): state chips for a
 * revision / replica / usage, the per-phase "what is effective now" summary, one merged Paper + Live history for the
 * timeline, the list's key figures and what a rollback changes. Everything is derived from the `ResearchBinding` the
 * engine sent — nothing is counted that the DTO does not carry. Pure: specs drive it.
 */
import {
  NOT_SENT,
  utcStamp,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import type {
  BindingDecision,
  BindingPhase,
  BindingRevision,
  ReplicaState,
  ResearchBinding,
} from '../types/deploy.types';
import { replicaWait, stagedRevision, usageMeaning, type ReplicaWait } from './binding-logic';
import { engineUtcMs } from './studio-format';

/** The typed word for rolling back LIVE: it changes what every live strategy reading the alias receives. */
export const ROLLBACK_LIVE_WORD = 'ROLLBACK';

/** "22 Dec 2026, 14:05 UTC" for an engine instant (zone-less values are UTC); "—" when missing. */
export function bindingUtc(value: string | null | undefined, withTime = true): string {
  const ms = engineUtcMs(value);
  return ms === null ? NOT_SENT : utcStamp(new Date(ms).toISOString(), withTime);
}

/** A revision's status as a kit state (engine words kept as the label). */
export function revisionState(status: string | null | undefined): RkState {
  switch (status) {
    case 'Active':
      return {
        tone: 'ok',
        label: 'Active',
        hint: 'Effective now: decisions on this phase read it.',
      };
    case 'Staged':
      return {
        tone: 'info',
        label: 'Staged',
        hint: 'Qualified; switches when every expected replica has loaded the bundle.',
      };
    case 'Superseded':
      return { tone: 'neutral', label: 'Superseded', hint: 'A later revision replaced it.' };
    case 'RolledBack':
      return { tone: 'warn', label: 'Rolled back', hint: 'Withdrawn by a rollback.' };
    case 'Failed':
      return {
        tone: 'bad',
        label: 'Failed',
        hint: 'The switch failed (a replica failed or the deadline passed); it was never effective.',
      };
    default:
      return { tone: 'neutral', label: status || 'Unknown' };
  }
}

/** A replica's load state as a kit state. */
export function replicaState(state: string | null | undefined): RkState {
  switch (state) {
    case 'Loaded':
      return { tone: 'ok', label: 'Loaded' };
    case 'Pending':
      return { tone: 'info', label: 'Pending' };
    case 'Failed':
      return { tone: 'bad', label: 'Failed' };
    default:
      return { tone: 'warn', label: state || 'Unknown' };
  }
}

/** Usage as a chip: Required is the consequential one (entries are refused without a score). */
export function usageState(usage: string | null | undefined): RkState {
  const label = usage === 'DisplayOnly' ? 'Display only' : usage || 'Unknown';
  return {
    tone: usage === 'Required' ? 'warn' : 'neutral',
    label,
    hint: usage ? usageMeaning(usage) : undefined,
  };
}

/** "Organisation" or "Strategy #42" with the strategy's route. */
export function scopeOf(b: Pick<ResearchBinding, 'strategyId'>): {
  label: string;
  route: string | null;
} {
  return b.strategyId
    ? { label: `Strategy #${b.strategyId}`, route: `/strategies/${b.strategyId}` }
    : { label: 'Organisation', route: null };
}

/** "rev 3 · #11": the number people read AND the id the engine uses for predecessors and decisions. */
export function revisionRef(r: Pick<BindingRevision, 'revisionNumber' | 'id'>): string {
  return `rev ${r.revisionNumber} · #${r.id}`;
}

/** The predecessor of a revision, resolved to its number when it is one of this binding's revisions. */
export function predecessorText(
  b: Pick<ResearchBinding, 'revisions'>,
  r: Pick<BindingRevision, 'predecessorRevisionId'>,
): string {
  const id = r.predecessorRevisionId;
  if (!id) return 'none';
  const p = b.revisions.find((x) => x.id === id);
  return p ? `${p.phase} ${revisionRef(p)}` : `#${id} (not in this binding)`;
}

/** The revision a decision read, resolved to "Live rev 2 · #10" when it is one of this binding's revisions. */
export function decisionRevisionText(
  b: Pick<ResearchBinding, 'revisions'> | null | undefined,
  d: Pick<BindingDecision, 'bindingRevisionId'>,
): string {
  const id = d.bindingRevisionId;
  if (!id) return 'none';
  const r = b?.revisions.find((x) => x.id === id);
  return r ? `${r.phase} ${revisionRef(r)}` : `#${id}`;
}

export interface PhaseView {
  readonly phase: BindingPhase;
  readonly effective: BindingRevision | null;
  readonly staged: BindingRevision | null;
  readonly state: RkState;
  /** "since 12 Dec 2026, 00:00 UTC" or a sentence saying nothing is effective. */
  readonly since: string;
  /** What the staged switch waits for (null without a staged revision on this phase). */
  readonly wait: ReplicaWait | null;
  /** Revisions recorded for this phase. */
  readonly revisions: number;
  /** Required + nothing effective: reads on this phase abstain and entries are refused. */
  readonly abstains: boolean;
}

/** What a phase serves now (the answer the binding detail leads with). */
export function phaseView(b: ResearchBinding, phase: BindingPhase): PhaseView {
  const effective = phase === 'Live' ? b.activeLive : b.activePaper;
  const staged = b.revisions.find((r) => r.status === 'Staged' && r.phase === phase) ?? null;
  const abstains = !effective && b.usage === 'Required';
  const state: RkState = effective
    ? { tone: 'ok', label: `Active rev ${effective.revisionNumber}` }
    : staged
      ? { tone: 'info', label: `Staged rev ${staged.revisionNumber}` }
      : abstains
        ? {
            tone: 'bad',
            label: 'Nothing effective',
            hint: 'Required: reads abstain and strategies open no new entries.',
          }
        : { tone: 'neutral', label: 'Nothing effective', hint: 'Reads return na.' };
  const since = effective
    ? `since ${bindingUtc(effective.effectiveFromUtc)}`
    : `Nothing has qualified for ${phase}${abstains ? ' — Required reads abstain' : ''}.`;
  return {
    phase,
    effective,
    staged,
    state,
    since,
    wait: staged
      ? replicaWait(staged.replicas.length ? staged.replicas : b.replicas, staged.bundleHash)
      : null,
    revisions: b.revisions.filter((r) => (r.phase === 'Live' ? 'Live' : 'Paper') === phase).length,
    abstains,
  };
}

/**
 * One history for both phases, newest first: each revision at its latest recorded instant (switched, else effective
 * from, else created), with its kind, status, release / trial, interval, predecessor and reason.
 */
export function bindingHistory(b: ResearchBinding): RkTimelineItem[] {
  const at = (r: BindingRevision) => r.resolvedAtUtc ?? r.effectiveFromUtc ?? r.createdAtUtc;
  return [...b.revisions]
    .sort(
      (x, y) =>
        (engineUtcMs(at(y)) ?? 0) - (engineUtcMs(at(x)) ?? 0) ||
        y.revisionNumber - x.revisionNumber,
    )
    .map((r) => {
      const from = r.effectiveFromUtc ? bindingUtc(r.effectiveFromUtc) : null;
      const to = r.effectiveToUtc
        ? bindingUtc(r.effectiveToUtc)
        : r.status === 'Active'
          ? 'now'
          : null;
      const interval = from ? `effective ${from} → ${to ?? NOT_SENT}` : 'never effective';
      const parts = [
        `release #${r.releaseId} · trial #${r.trialId}`,
        interval,
        `predecessor ${predecessorText(b, r)}`,
        `by ${r.createdBy || 'unknown'}`,
      ];
      if (r.reason) parts.push(`“${r.reason}”`);
      return {
        id: r.id,
        at: at(r) ? new Date(engineUtcMs(at(r)) ?? 0).toISOString() : null,
        kind: r.kind === 'Rollback' ? 'Rollback' : 'Qualification',
        title: `${r.phase} ${revisionRef(r)}`,
        state: revisionState(r.status),
        detail: parts.join(' · '),
        testId: `rs-binding-history-${r.id}`,
      } satisfies RkTimelineItem;
    });
}

export interface BindingsSummary {
  readonly total: number;
  readonly archived: number;
  readonly live: number;
  readonly paper: number;
  readonly staged: number;
  /** The earliest stage deadline among staged revisions (engine instant), or null. */
  readonly earliestDeadline: string | null;
  /** Required bindings with nothing effective on Live (live reads abstain, entries are refused). */
  readonly requiredWithoutLive: number;
  readonly replicasReported: number;
  readonly replicasNotLoaded: number;
}

/** The bindings list's key figures, from the rows the engine sent (archived rows only when included). */
export function bindingsSummary(list: readonly ResearchBinding[]): BindingsSummary {
  const active = list.filter((b) => !b.isArchived);
  const staged = list.flatMap((b) => b.revisions.filter((r) => r.status === 'Staged'));
  const deadlines = staged
    .map((r) => r.stageDeadlineUtc)
    .filter((d): d is string => !!d)
    .sort((a, b) => (engineUtcMs(a) ?? 0) - (engineUtcMs(b) ?? 0));
  const replicas: ReplicaState[] = list.flatMap((b) => b.replicas);
  return {
    total: list.length,
    archived: list.length - active.length,
    live: active.filter((b) => !!b.activeLive).length,
    paper: active.filter((b) => !!b.activePaper).length,
    staged: staged.length,
    earliestDeadline: deadlines[0] ?? null,
    requiredWithoutLive: active.filter((b) => b.usage === 'Required' && !b.activeLive).length,
    replicasReported: replicas.length,
    replicasNotLoaded: replicas.filter((r) => r.state !== 'Loaded').length,
  };
}

/** "2 of 3 loaded" for a binding's replicas, or null when none reported. */
export function replicaCount(b: Pick<ResearchBinding, 'replicas'>): string | null {
  if (!b.replicas.length) return null;
  const loaded = b.replicas.filter((r) => r.state === 'Loaded').length;
  return `${loaded} of ${b.replicas.length} loaded`;
}

/** A binding matches a list search on its alias, market, target key or description. */
export function bindingMatches(b: ResearchBinding, search: string): boolean {
  const s = search.trim().toLowerCase();
  if (!s) return true;
  return [b.alias, b.pineAlias, `${b.symbol} ${b.timeframe}`, b.targetKey, b.description ?? '']
    .join(' ')
    .toLowerCase()
    .includes(s);
}

export interface RollbackPlan {
  readonly changes: string[];
  readonly unchanged: string[];
  readonly undo: string;
}

/** What rolling a phase back changes, from the binding's revisions (the engine decides; this states the rule). */
export function rollbackPlan(b: ResearchBinding, phase: BindingPhase): RollbackPlan {
  const active = b.revisions.find((r) => r.phase === phase && r.status === 'Active') ?? null;
  const predecessor = active?.predecessorRevisionId
    ? (b.revisions.find((r) => r.id === active.predecessorRevisionId) ?? null)
    : null;
  const changes: string[] = [];
  if (active)
    changes.push(
      `${phase} ${revisionRef(active)} (release #${active.releaseId}) stops being effective immediately.`,
    );
  changes.push(
    predecessor
      ? `A new revision restores release #${predecessor.releaseId} (${revisionRef(predecessor)}).`
      : `Nothing will be effective on ${phase}: ${
          b.usage === 'Required'
            ? 'Required reads abstain and strategies open no new entries.'
            : 'reads return na.'
        }`,
  );
  if (phase === 'Live')
    changes.push('Every live strategy reading binding:' + b.alias + ' receives the new answer.');
  return {
    changes,
    unchanged: [
      "Strategies' own lifecycle, exits, stops and the protection of existing positions.",
      'History: the rolled-back revision and its record are kept.',
    ],
    undo: 'Not undone by a click: qualify the release again to restore it.',
  };
}

/** True once the stage deadline is in the past (`now` passed by the caller; specs pin it). */
export function deadlinePassed(r: Pick<BindingRevision, 'stageDeadlineUtc'>, now: number): boolean {
  const ms = engineUtcMs(r.stageDeadlineUtc);
  return ms !== null && ms < now;
}

/** Staged anywhere on the binding (the list's "Staged now" cell). */
export function stagedText(b: ResearchBinding): string | null {
  const st = stagedRevision(b);
  if (!st) return null;
  return `${st.phase} rev ${st.revisionNumber}${
    st.stageDeadlineUtc ? `, deadline ${bindingUtc(st.stageDeadlineUtc)}` : ''
  }`;
}
