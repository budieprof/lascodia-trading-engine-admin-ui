/**
 * The study as an editable pipeline graph (plan §1, Research Studio view: "Editable graph"): data → feature sets →
 * target → learners (feature set × learner = candidates) → ensembles / stacking → validation → evaluation, built from
 * the ONE typed representation (`StudyModel`, stable node ids) — never a second copy of the study. Pure: the graph
 * component and its specs read it; every edit the graph offers is one of `study-edits.ts`'s byte-preserving functions.
 */
import type { ResearchStudyTrial, StudyPlan } from '../research-studio.types';
import type { StudyModel } from './study-model';

export type GraphNodeKind =
  | 'dataset'
  | 'context'
  | 'sideInput'
  | 'featureSet'
  | 'target'
  | 'learner'
  | 'ensemble'
  | 'validation'
  | 'evaluation'
  | 'sourceOnly';

/** Where opening a node leads: a section of the visual editor, another tab's editor, or the node's source line. */
export type GraphOpen =
  | { kind: 'form'; node: string }
  | { kind: 'tab'; tab: 'data' | 'featureStudio' | 'models' | 'target' }
  | { kind: 'source'; line: number };

export interface GraphNode {
  /** Stable id (the model's node id where one exists, so selection survives edits). */
  id: string;
  kind: GraphNodeKind;
  /** Column of the pipeline (0 = data … 6 = evaluation, 7 = source-only). */
  column: number;
  row: number;
  label: string;
  detail: string;
  badges: string[];
  open: GraphOpen;
  /** Shown dashed: written in a form the visual editor cannot show (kept byte for byte). */
  sourceOnly: boolean;
  /** The learner id / feature-set name / ensemble id the node stands for (edits address it). */
  key: string | null;
  /** The model index (learners, ensembles) for edits. */
  index: number | null;
}

export interface GraphEdge {
  from: string;
  to: string;
  label: string;
}

export interface StudyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  columns: readonly string[];
  /** Feature set × learner combinations the run fits (searched grid/random learners count their variants). */
  candidates: number;
}

export const GRAPH_COLUMNS = [
  'Data',
  'Feature sets',
  'Target',
  'Learners',
  'Ensembles',
  'Validation',
  'Evaluation',
  'Source-only',
] as const;

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback;
}

/** A learner id the ensemble member names (searched variants `id.k` belong to `id`). */
export function memberLearner(member: string, learnerIds: readonly string[]): string | null {
  if (learnerIds.includes(member)) return member;
  const base = member.includes('.') ? member.slice(0, member.lastIndexOf('.')) : member;
  return learnerIds.includes(base) ? base : null;
}

function variantsOf(
  search: { mode: string; budget: number | null; space: Record<string, number[]> } | null,
): number {
  if (!search) return 1;
  if (search.mode === 'halving' || search.mode === 'tpe') return 1;
  const grid = Object.values(search.space).reduce((n, v) => n * Math.max(1, v.length), 1);
  return search.mode === 'random' && search.budget ? Math.min(search.budget, grid) : grid;
}

/** Builds the graph of one study model (null when the document does not open in the visual editor). */
export function buildStudyGraph(
  model: StudyModel,
  plan: StudyPlan | null = null,
): StudyGraph | null {
  if (!model.visualAvailable || !model.value) return null;
  const doc = model.value;
  const ds = obj(doc['dataset']) ?? {};
  const target = obj(doc['target']) ?? {};
  const validation = obj(doc['validation']) ?? {};
  const evaluation = obj(doc['evaluation']) ?? {};
  const costs = obj(evaluation['costs']) ?? {};
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const rows = new Map<number, number>();
  const add = (n: Omit<GraphNode, 'row'>): GraphNode => {
    const row = rows.get(n.column) ?? 0;
    rows.set(n.column, row + 1);
    const node = { ...n, row };
    nodes.push(node);
    return node;
  };

  // ── Data ──
  const pooled = arr(ds['pooledSymbols'])
    .map((s) => str(s))
    .filter(Boolean);
  const dataset = add({
    id: 'graph:dataset',
    kind: 'dataset',
    column: 0,
    label: `Dataset ${str(ds['symbol'], '?')} ${str(ds['timeframe'], 'H1')}`,
    detail: [
      `${str(ds['fromUtc']).slice(0, 10) || '?'} → ${str(ds['toExclusiveUtc']).slice(0, 10) || '?'}`,
      pooled.length ? `pooled with ${pooled.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    badges: [
      pooled.length ? `${pooled.length + 1} symbols` : '',
      obj(ds['source']) ? 'source asserted' : '',
    ].filter(Boolean),
    open: { kind: 'form', node: 'section:dataset' },
    sourceOnly: false,
    key: null,
    index: null,
  });
  arr(ds['contextSeries']).forEach((c, i) => {
    const o = obj(c) ?? {};
    const n = add({
      id: `graph:context:${i}`,
      kind: 'context',
      column: 0,
      label: `Context ${str(o['id'], `#${i + 1}`)}`,
      detail: `${str(o['symbol'], '?')} ${str(o['timeframe'], '?')}${o['maxAgeMinutes'] != null ? ` · max age ${str(o['maxAgeMinutes'])} min` : ''}`,
      badges: obj(o['fallback']) ? ['fallback'] : [],
      open: { kind: 'tab', tab: 'data' },
      sourceOnly: false,
      key: str(o['id']) || null,
      index: i,
    });
    edges.push({ from: n.id, to: dataset.id, label: 'request.security context' });
  });
  arr(ds['sideInputs']).forEach((c, i) => {
    const o = obj(c) ?? {};
    const n = add({
      id: `graph:side:${i}`,
      kind: 'sideInput',
      column: 0,
      label: `Side input ${str(o['id'], `#${i + 1}`)}`,
      detail: [str(o['kind'], 'economic'), str(o['field']), str(o['country']), str(o['value'])]
        .filter(Boolean)
        .join(' · '),
      badges: o['maxAgeMinutes'] != null ? [`≤ ${str(o['maxAgeMinutes'])} min old`] : [],
      open: { kind: 'tab', tab: 'data' },
      sourceOnly: false,
      key: str(o['id']) || null,
      index: i,
    });
    edges.push({ from: n.id, to: dataset.id, label: 'point-in-time join' });
  });

  // ── Feature sets ──
  for (const fs of model.featureSets) {
    const n = add({
      id: fs.id,
      kind: 'featureSet',
      column: 1,
      label: `Feature set ${fs.name}`,
      detail: fs.outputs
        ? fs.outputs.join(', ') || 'no outputs'
        : 'written in a form the editor cannot show',
      badges: fs.outputs
        ? [`${fs.outputs.length} output${fs.outputs.length === 1 ? '' : 's'}`]
        : [],
      open: { kind: 'form', node: fs.id },
      sourceOnly: !fs.representable,
      key: fs.name,
      index: null,
    });
    edges.push({ from: dataset.id, to: n.id, label: 'feature program on the bars' });
  }

  // ── Target ──
  const tType = str(target['type'], 'longBarrierFirst');
  const targetNode = add({
    id: 'graph:target',
    kind: 'target',
    column: 2,
    label: `Target ${tType}`,
    detail: [
      `horizon ${str(target['horizonBars'], '24')} bars`,
      target['taskType'] ? `task ${str(target['taskType'])}` : '',
      tType === 'customExpression' ? 'custom expression' : '',
    ]
      .filter(Boolean)
      .join(' · '),
    badges: target['classMap'] ? ['class map'] : [],
    // Build › Target (2026-12-23): the target is edited on its own tab; the Study tab shows a summary.
    open: { kind: 'tab', tab: 'target' },
    sourceOnly: false,
    key: null,
    index: null,
  });
  edges.push({ from: dataset.id, to: targetNode.id, label: 'labels on BID candles' });

  // ── Learners: each feature set × learner is a candidate ──
  const learnerIds = model.learners.map((l) => l.learnerId);
  let candidates = 0;
  for (const l of model.learners) {
    const variants = variantsOf(l.search);
    candidates += variants * Math.max(1, model.featureSets.length);
    const badges: string[] = [];
    if (l.search)
      badges.push(
        l.search.mode === 'halving' || l.search.mode === 'tpe'
          ? `${l.search.mode} search`
          : `${l.search.mode} ×${variants}`,
      );
    if (l.preprocess) badges.push('preprocess');
    if (l.incompatible.length) badges.push(`${l.incompatible.length} refused parameter(s)`);
    const n = add({
      id: l.id,
      kind: 'learner',
      column: 3,
      label: `Learner ${l.learnerId || `#${l.index + 1}`}`,
      detail: `${l.type || '(no type)'} · ${model.featureSets.length} candidate${model.featureSets.length === 1 ? '' : 's'}`,
      badges,
      open: { kind: 'form', node: l.id },
      sourceOnly: !l.representable,
      key: l.learnerId,
      index: l.index,
    });
    for (const fs of model.featureSets)
      edges.push({ from: fs.id, to: n.id, label: `candidate ${fs.name}/${l.learnerId}` });
    edges.push({ from: targetNode.id, to: n.id, label: 'fit target' });
  }

  // ── Ensembles ──
  for (const e of model.ensembles) {
    const stacking = e.method === 'stacking';
    const n = add({
      id: e.id,
      kind: 'ensemble',
      column: 4,
      label: `Ensemble ${e.ensembleId}`,
      detail: `${stacking ? 'stacking' : 'fixed weights'} on ${e.featureSet || '?'} · ${e.members.length} member${e.members.length === 1 ? '' : 's'}`,
      badges: stacking ? [`inner folds ${e.innerFolds ?? 3}`] : e.weights ? ['weighted'] : [],
      open: { kind: 'form', node: e.id },
      sourceOnly: !e.representable,
      key: e.ensembleId,
      index: e.index,
    });
    const fs = model.featureSets.find((f) => f.name === e.featureSet);
    if (fs) edges.push({ from: fs.id, to: n.id, label: `feature set ${fs.name}` });
    for (const m of e.members) {
      const lid = memberLearner(m, learnerIds);
      const l = model.learners.find((x) => x.learnerId === lid);
      if (l) edges.push({ from: l.id, to: n.id, label: `member ${m}` });
    }
  }

  // ── Validation and evaluation ──
  const vType = str(validation['type'], 'rolling');
  const folds = plan?.folds.length ?? null;
  const validationNode = add({
    id: 'graph:validation',
    kind: 'validation',
    column: 5,
    label: `Validation ${vType}`,
    detail: [
      `fit ${str(validation['fitMonths'], '30')} · cal ${str(validation['calibrationMonths'], '6')} · test ${str(validation['testMonths'], '6')} months`,
      folds != null ? `${folds} fold${folds === 1 ? '' : 's'}` : 'folds after validation',
    ].join(' · '),
    badges: [
      validation['holdoutFromUtc'] ? 'holdout reserved' : '',
      validation['negativeControl'] ? 'negative control' : '',
    ].filter(Boolean),
    open: { kind: 'form', node: 'section:validation' },
    sourceOnly: false,
    key: null,
    index: null,
  });
  for (const n of nodes)
    if (n.kind === 'learner' || n.kind === 'ensemble')
      edges.push({ from: n.id, to: validationNode.id, label: 'folds' });
  const scenarios = arr(evaluation['costScenarios']).length;
  const evaluationNode = add({
    id: 'graph:evaluation',
    kind: 'evaluation',
    column: 6,
    label: 'Evaluation',
    detail: [
      `threshold ${str(evaluation['decisionThreshold'], '0.6')}`,
      `spread ${str(costs['spreadPips'], '1')} pips`,
      `max trials ${str(evaluation['maxTrials'], '8')}`,
    ].join(' · '),
    badges: [
      scenarios ? `${scenarios} cost scenario${scenarios === 1 ? '' : 's'}` : '',
      obj(evaluation['robustness']) ? 'robustness' : '',
    ].filter(Boolean),
    open: { kind: 'form', node: 'section:evaluation' },
    sourceOnly: false,
    key: null,
    index: null,
  });
  edges.push({ from: validationNode.id, to: evaluationNode.id, label: 'out-of-sample scores' });

  // ── Source-only nodes: kept byte for byte, opened in the source ──
  for (const so of model.sourceOnly)
    add({
      id: so.id,
      kind: 'sourceOnly',
      column: 7,
      label: `Source-only ${so.enginePath}`,
      detail: so.reason,
      badges: [`line ${so.line}`],
      open: { kind: 'source', line: so.line },
      sourceOnly: true,
      key: null,
      index: null,
    });

  return { nodes, edges, columns: GRAPH_COLUMNS, candidates };
}

/**
 * The node keyboard focus moves to: ↑/↓ within a column, ←/→ to the nearest row of the nearest non-empty column,
 * Home/End to the first/last node. Null when the key does not move.
 */
export function moveFocus(graph: StudyGraph, fromId: string, key: string): string | null {
  const from = graph.nodes.find((n) => n.id === fromId) ?? graph.nodes[0];
  if (!from) return null;
  const inCol = (c: number) =>
    graph.nodes.filter((n) => n.column === c).sort((a, b) => a.row - b.row);
  switch (key) {
    case 'ArrowUp':
    case 'ArrowDown': {
      const col = inCol(from.column);
      const i = col.findIndex((n) => n.id === from.id) + (key === 'ArrowDown' ? 1 : -1);
      return col[i]?.id ?? null;
    }
    case 'ArrowLeft':
    case 'ArrowRight': {
      const step = key === 'ArrowRight' ? 1 : -1;
      for (let c = from.column + step; c >= 0 && c < GRAPH_COLUMNS.length; c += step) {
        const col = inCol(c);
        if (col.length) return col[Math.min(from.row, col.length - 1)].id;
      }
      return null;
    }
    case 'Home':
      return graph.nodes[0]?.id ?? null;
    case 'End':
      return graph.nodes[graph.nodes.length - 1]?.id ?? null;
    default:
      return null;
  }
}

/** Edges into and out of a node, in words (the table view and the node's accessible description). */
export function connectionsOf(graph: StudyGraph, id: string): { into: string[]; out: string[] } {
  const name = (nid: string) => graph.nodes.find((n) => n.id === nid)?.label ?? nid;
  return {
    into: graph.edges.filter((e) => e.to === id).map((e) => `${name(e.from)} (${e.label})`),
    out: graph.edges.filter((e) => e.from === id).map((e) => `${name(e.to)} (${e.label})`),
  };
}

/** Why a learner cannot be removed from the graph (an ensemble names it), or null. */
export function learnerRemovalBlock(model: StudyModel, learnerId: string): string | null {
  const ids = model.learners.map((l) => l.learnerId);
  const users = model.ensembles.filter((e) =>
    e.members.some((m) => memberLearner(m, ids) === learnerId),
  );
  if (users.length)
    return `Ensemble${users.length === 1 ? '' : 's'} ${users.map((e) => e.ensembleId).join(', ')} name${users.length === 1 ? 's' : ''} it: remove it there first.`;
  if (model.learners.length <= 1) return 'A study needs at least one learner.';
  return null;
}

/** Why a feature set cannot be removed (an ensemble reads it, or it is the last one), or null. */
export function featureSetRemovalBlock(model: StudyModel, name: string): string | null {
  const users = model.ensembles.filter((e) => e.featureSet === name);
  if (users.length)
    return `Ensemble ${users.map((e) => e.ensembleId).join(', ')} reads it: change the ensemble first.`;
  if (model.featureSets.length <= 1) return 'A study needs at least one feature set.';
  return null;
}

/** Problems with a new ensemble from selected learners (the engine has the final say). */
export function newEnsembleProblems(
  model: StudyModel,
  members: readonly string[],
  featureSet: string,
): string[] {
  const p: string[] = [];
  if (members.length < 2) p.push('Select at least two learners for an ensemble.');
  if (members.length > 8) p.push('An ensemble has at most 8 members.');
  if (!model.featureSets.some((f) => f.name === featureSet))
    p.push('Choose the feature set the ensemble blends on.');
  if (model.ensembles.length >= 4) p.push('A study has at most 4 ensembles.');
  return p;
}

// ── A model's training examples (plan §1 "Selecting a model opens its training examples") ──

export interface TrialExampleRow {
  fold: number;
  fitFrom: string;
  fitTo: string;
  fitRows: number;
  calFrom: string;
  calTo: string;
  calibrationRows: number;
  testFrom: string;
  testTo: string;
  testRows: number;
  /** "fit purged 24 · cal purged 24 · cal embargo 24 · test embargo 24 · unlabelled 3" (zeros left out). */
  excluded: string;
  eventRate: string;
}

/** Per fold: the windows and row counts of each partition, from the trial's stored fold results. */
export function trialExampleRows(trial: ResearchStudyTrial): TrialExampleRow[] {
  return (trial.metrics?.folds ?? []).map((f) => {
    const x = f.exclusions;
    const parts = [
      x.fitPurged ? `fit purged ${x.fitPurged}` : '',
      x.calibrationPurged ? `cal purged ${x.calibrationPurged}` : '',
      x.calibrationEmbargoed ? `cal embargo ${x.calibrationEmbargoed}` : '',
      x.testEmbargoed ? `test embargo ${x.testEmbargoed}` : '',
      x.unlabelled ? `unlabelled ${x.unlabelled}` : '',
    ].filter(Boolean);
    return {
      fold: f.window.index,
      fitFrom: f.window.fitStartUtc,
      fitTo: f.window.calibrationStartUtc,
      fitRows: f.fitRows,
      calFrom: f.window.calibrationStartUtc,
      calTo: f.window.testStartUtc,
      calibrationRows: f.calibrationRows,
      testFrom: f.window.testStartUtc,
      testTo: f.window.testEndUtc,
      testRows: f.testRows,
      excluded: parts.join(' · ') || 'none',
      eventRate: `${(f.trainingEventRate * 100).toFixed(1)}%`,
    };
  });
}
