import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { LearnerSpec, StudyPlan } from '../../research-studio.types';
import type { AdapterCapability } from '../../types/models.types';
import type { StudyModel } from '../../model/study-model';
import {
  addEnsemble,
  addFeatureSet,
  addLearner,
  removeEnsemble,
  removeFeatureSet,
  removeLearner,
  setEnsembleField,
  uniqueId,
} from '../../model/study-edits';
import { FALLBACK_LEARNERS, isIdentifier } from '../../model/study-schema';
import { learnerTypeOptions, studyTaskType } from '../../model/models-logic';
import {
  type GraphNode,
  type GraphOpen,
  buildStudyGraph,
  connectionsOf,
  featureSetRemovalBlock,
  learnerRemovalBlock,
  memberLearner,
  moveFocus,
  newEnsembleProblems,
} from '../../model/study-graph';
import type { VisualEdit } from '../visual-editor/visual-editor.component';

/** A value safe inside a double-quoted attribute selector (no CSS.escape in every runtime). */
export function attrValue(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

const NODE_W = 184;
const NODE_H = 66;
const COL_W = 214;
const ROW_H = 84;
const PAD = 12;

/**
 * The study as an editable pipeline graph (plan §1, Research Studio view). Built from the ONE typed model (stable node
 * ids); every action is a byte-preserving `study-edits.ts` edit emitted as a `VisualEdit`, so it joins the editor's one
 * history and comments survive. Nodes are buttons with a roving tab stop: arrow keys move between them, Enter opens the
 * node's form (or the source line of a source-only node), Space marks a learner for a new ensemble. The list below the
 * drawing is the same graph as a table (nodes, what feeds them, what they feed).
 */
@Component({
  selector: 'app-rs-study-graph',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    @if (graph(); as g) {
      <section class="sg" aria-labelledby="rs-sg-title" data-testid="rs-study-graph">
        <header class="sg__head">
          <h4 id="rs-sg-title">Study graph</h4>
          <span class="muted small">
            {{ g.nodes.length }} nodes · {{ g.candidates }} candidate fit{{
              g.candidates === 1 ? '' : 's'
            }}
            per fold (feature set × learner) · arrow keys move, Enter opens, Space marks a learner
          </span>
        </header>
        <div class="sg__scroll">
          <div
            class="sg__canvas"
            role="group"
            aria-label="Study graph: data, feature sets, target, learners, ensembles, validation, evaluation"
            [style.width.px]="width()"
            [style.height.px]="height()"
          >
            <svg
              class="sg__edges"
              [attr.width]="width()"
              [attr.height]="height()"
              aria-hidden="true"
            >
              @for (e of edgePaths(); track e.key) {
                <path [attr.d]="e.d" [class.hot]="e.hot" />
              }
            </svg>
            @for (c of g.columns; track c; let ci = $index) {
              @if (columnUsed(ci)) {
                <span class="sg__col" [style.left.px]="x(ci)" aria-hidden="true">{{ c }}</span>
              }
            }
            @for (n of g.nodes; track n.id) {
              <button
                type="button"
                class="sg__node"
                [class.sg__node--so]="n.sourceOnly"
                [class.sg__node--sel]="selectedId() === n.id"
                [class.sg__node--marked]="marked().includes(n.key ?? '') && n.kind === 'learner'"
                [attr.data-kind]="n.kind"
                [attr.data-graph-node]="n.id"
                [attr.data-testid]="'rs-graph-node-' + testKey(n)"
                [style.left.px]="x(n.column)"
                [style.top.px]="y(n.row)"
                [tabindex]="focusId() === n.id ? 0 : -1"
                [attr.aria-label]="ariaLabel(n)"
                [attr.aria-pressed]="n.kind === 'learner' ? marked().includes(n.key ?? '') : null"
                (focus)="focusRequest.set(n.id)"
                (click)="select(n)"
                (dblclick)="open(n)"
                (keydown)="onKey($event, n)"
              >
                <span class="sg__label">{{ n.label }}</span>
                <span class="sg__detail">{{ n.detail }}</span>
                @if (n.badges.length || n.sourceOnly) {
                  <span class="sg__badges">
                    @if (n.sourceOnly) {
                      <span class="badge badge--so">source-only</span>
                    }
                    @for (b of n.badges; track b) {
                      <span class="badge">{{ b }}</span>
                    }
                  </span>
                }
              </button>
            }
          </div>
        </div>

        @if (selected(); as n) {
          <div
            class="sg__panel"
            role="region"
            [attr.aria-label]="'Selected: ' + n.label"
            data-testid="rs-graph-selected"
          >
            <p class="small">
              <strong>{{ n.label }}</strong> — {{ n.detail }}
            </p>
            @let c = connections();
            <p class="muted small">
              Fed by: {{ c.into.length ? c.into.join('; ') : 'nothing' }} · Feeds:
              {{ c.out.length ? c.out.join('; ') : 'nothing' }}
            </p>
            <div class="row">
              <button
                type="button"
                class="btn btn-sm"
                (click)="open(n)"
                data-testid="rs-graph-open"
              >
                {{
                  n.open.kind === 'source'
                    ? 'Open in the source'
                    : n.open.kind === 'tab'
                      ? 'Open its editor'
                      : 'Open its form'
                }}
              </button>
              @if (!readOnly()) {
                @if (n.kind === 'learner' && n.index !== null) {
                  @let block = learnerBlock(n.key ?? '');
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="!!block"
                    [title]="block ?? 'Remove this learner'"
                    (click)="removeLearnerAt(n)"
                    data-testid="rs-graph-remove-learner"
                  >
                    Remove learner
                  </button>
                  @if (block) {
                    <span class="muted small">{{ block }}</span>
                  }
                }
                @if (n.kind === 'featureSet' && n.key) {
                  @let fblock = featureSetBlock(n.key);
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="!!fblock"
                    [title]="fblock ?? 'Remove this feature set'"
                    (click)="removeSet(n.key)"
                    data-testid="rs-graph-remove-set"
                  >
                    Remove feature set
                  </button>
                  @if (fblock) {
                    <span class="muted small">{{ fblock }}</span>
                  }
                }
                @if (n.kind === 'ensemble' && n.index !== null) {
                  @let ei = n.index || 0;
                  @let e = model().ensembles[ei];
                  @if (e?.representable) {
                    <label class="inline"
                      >Feature set
                      <select
                        class="input"
                        [ngModel]="e.featureSet"
                        (ngModelChange)="setEnsembleSet(ei, $event)"
                        data-testid="rs-graph-ens-set"
                      >
                        @for (fs of model().featureSets; track fs.id) {
                          <option [value]="fs.name" [selected]="fs.name === e.featureSet">
                            {{ fs.name }}
                          </option>
                        }
                      </select>
                    </label>
                    <fieldset class="inline-set">
                      <legend class="small">Members</legend>
                      @for (l of model().learners; track l.id) {
                        <label class="inline">
                          <input
                            type="checkbox"
                            [checked]="isMember(e.members, l.learnerId)"
                            (change)="
                              toggleMember(ei, e.members, l.learnerId, $any($event.target).checked)
                            "
                            [attr.data-testid]="'rs-graph-ens-member-' + l.learnerId"
                          />
                          {{ l.learnerId }}
                        </label>
                      }
                    </fieldset>
                  }
                  <button
                    type="button"
                    class="btn btn-sm"
                    (click)="removeEnsembleAt(ei)"
                    data-testid="rs-graph-remove-ensemble"
                  >
                    Remove ensemble
                  </button>
                }
              }
            </div>
            @if (memberProblem()) {
              <p class="problem" role="alert">{{ memberProblem() }}</p>
            }
          </div>
        }

        @if (!readOnly()) {
          <div class="sg__actions" role="group" aria-label="Add to the study">
            <div class="row">
              <label class="inline"
                >New learner type
                <select
                  class="input"
                  [ngModel]="newType()"
                  (ngModelChange)="chosenType.set($event)"
                  data-testid="rs-graph-new-learner-type"
                >
                  @for (s of offered(); track s.type) {
                    <option [value]="s.type" [selected]="s.type === newType()">{{ s.type }}</option>
                  }
                </select>
              </label>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="!offered().length || model().learners.length >= 4"
                (click)="addLearnerOfType()"
                data-testid="rs-graph-add-learner"
              >
                Add learner
              </button>
            </div>
            <div class="row">
              <label class="inline"
                >New feature set
                <input
                  class="input"
                  [ngModel]="newSetName()"
                  (ngModelChange)="newSetName.set($event)"
                  placeholder="e.g. trend"
                  data-testid="rs-graph-new-set-name"
                />
              </label>
              @for (o of featureOutputs(); track o) {
                <label class="inline">
                  <input
                    type="checkbox"
                    [checked]="newSetOutputs().includes(o)"
                    (change)="toggleOutput(o, $any($event.target).checked)"
                  />
                  {{ o }}
                </label>
              }
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="!!newSetProblem()"
                [title]="newSetProblem() ?? 'Add the feature set'"
                (click)="addSet()"
                data-testid="rs-graph-add-set"
              >
                Add feature set
              </button>
              @if (newSetName() && newSetProblem()) {
                <span class="muted small">{{ newSetProblem() }}</span>
              }
            </div>
            <div class="row">
              <span class="small"
                >Marked learners:
                {{ marked().length ? marked().join(', ') : 'none (Space on a learner node)' }}</span
              >
              <label class="inline"
                >on
                <select
                  class="input"
                  [ngModel]="ensembleSet()"
                  (ngModelChange)="chosenEnsembleSet.set($event)"
                  data-testid="rs-graph-new-ens-set"
                >
                  @for (fs of model().featureSets; track fs.id) {
                    <option [value]="fs.name" [selected]="fs.name === ensembleSet()">
                      {{ fs.name }}
                    </option>
                  }
                </select>
              </label>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="ensembleProblems().length > 0"
                [title]="ensembleProblems().join(' ') || 'Add an ensemble of the marked learners'"
                (click)="addEnsembleOfMarked()"
                data-testid="rs-graph-add-ensemble"
              >
                New ensemble from marked
              </button>
            </div>
          </div>
        }

        <details class="sg__table">
          <summary class="small">The graph as a table</summary>
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Study graph nodes">
            <table class="tbl" data-testid="rs-graph-table">
              <caption> Nodes of the study graph, what feeds them and what they feed </caption>
              <thead>
                <tr>
                  <th scope="col">Node</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Detail</th>
                  <th scope="col">Fed by</th>
                  <th scope="col">Feeds</th>
                </tr>
              </thead>
              <tbody>
                @for (n of g.nodes; track n.id) {
                  @let c = connectionsFor(n.id);
                  <tr>
                    <th scope="row">
                      {{ n.label }}
                      @if (n.sourceOnly) {
                        (source-only)
                      }
                    </th>
                    <td>{{ g.columns[n.column] }}</td>
                    <td>{{ n.detail }}</td>
                    <td>{{ c.into.join('; ') || '—' }}</td>
                    <td>{{ c.out.join('; ') || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </details>
      </section>
    } @else {
      <p class="muted small" role="status" data-testid="rs-graph-unavailable">
        The study graph needs a document that parses: fix it in the source first.
      </p>
    }
  `,
  styles: [
    `
      .sg {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin-bottom: 10px;
      }
      .sg__head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: baseline;
      }
      .sg__head h4 {
        margin: 0;
      }
      .sg__scroll {
        overflow: auto;
        max-width: 100%;
      }
      .sg__canvas {
        position: relative;
        min-width: 100%;
      }
      .sg__edges {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      .sg__edges path {
        fill: none;
        stroke: var(--border, #999);
        stroke-width: 1.2;
      }
      .sg__edges path.hot {
        stroke: var(--accent, #0071e3);
        stroke-width: 2;
      }
      .sg__col {
        position: absolute;
        top: 0;
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }
      .sg__node {
        position: absolute;
        width: ${NODE_W}px;
        height: ${NODE_H}px;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 2px;
        text-align: left;
        padding: 4px 6px;
        border: 1px solid var(--border);
        border-radius: 6px;
        background: var(--bg-secondary, transparent);
        color: inherit;
        font: inherit;
        font-size: 0.75rem;
        cursor: pointer;
        overflow: hidden;
      }
      .sg__node:focus-visible {
        outline: 2px solid var(--accent, #0071e3);
        outline-offset: 2px;
      }
      .sg__node--so {
        border-style: dashed;
      }
      .sg__node--sel {
        border-color: var(--accent, #0071e3);
        border-width: 2px;
      }
      .sg__node--marked {
        box-shadow: inset 4px 0 0 var(--accent, #0071e3);
      }
      .sg__label {
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sg__detail {
        color: var(--text-secondary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sg__badges {
        display: flex;
        gap: 3px;
        flex-wrap: nowrap;
        overflow: hidden;
      }
      .badge {
        font-size: 0.65rem;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 0 4px;
        white-space: nowrap;
      }
      .badge--so {
        border-style: dashed;
      }
      .sg__panel,
      .sg__actions {
        margin-top: 8px;
        border-top: 1px solid var(--border);
        padding-top: 6px;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
        margin: 4px 0;
      }
      .inline {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        font-size: 0.8rem;
      }
      .inline-set {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 6px;
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 2px 6px;
      }
      .problem {
        color: var(--loss, #d33);
        font-size: 0.8rem;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.8rem;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        border-bottom: 1px solid var(--border);
        padding: 2px 4px;
        text-align: left;
        vertical-align: top;
      }
    `,
  ],
})
export class StudyGraphComponent {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);

  readonly model = input.required<StudyModel>();
  readonly plan = input<StudyPlan | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly learnerSpecs = input<readonly LearnerSpec[] | null>(null);
  readonly adapters = input<readonly AdapterCapability[] | null>(null);
  readonly readOnly = input(false);

  readonly edit = output<VisualEdit>();
  /** Open a node: its visual-editor form, another tab's editor, or (source-only) its source line. */
  readonly openNode = output<GraphOpen>();

  readonly graph = computed(() => buildStudyGraph(this.model(), this.plan()));
  readonly selectedId = signal<string | null>(null);
  readonly focusRequest = signal<string | null>(null);
  /** The roving tab stop: the focused node, else the selected one, else the first. */
  readonly focusId = computed(() => {
    const g = this.graph();
    if (!g || !g.nodes.length) return null;
    const want = this.focusRequest() ?? this.selectedId();
    return g.nodes.some((n) => n.id === want) ? want : g.nodes[0].id;
  });
  readonly selected = computed(
    () => this.graph()?.nodes.find((n) => n.id === this.selectedId()) ?? null,
  );
  readonly connections = computed(() => {
    const g = this.graph();
    const s = this.selectedId();
    return g && s ? connectionsOf(g, s) : { into: [], out: [] };
  });
  /** Learner ids marked (Space) for a new ensemble. */
  readonly marked = signal<string[]>([]);
  readonly memberProblem = signal<string | null>(null);

  readonly offered = computed(() =>
    learnerTypeOptions(
      this.learnerSpecs()?.length ? this.learnerSpecs()! : FALLBACK_LEARNERS,
      this.adapters(),
      studyTaskType(this.model().value),
    ),
  );
  readonly chosenType = signal<string | null>(null);
  readonly newType = computed(() => {
    const o = this.offered();
    const c = this.chosenType();
    return o.some((s) => s.type === c) ? c! : (o[0]?.type ?? '');
  });
  readonly newSetName = signal('');
  readonly newSetOutputs = signal<string[]>([]);
  readonly newSetProblem = computed(() => {
    const name = this.newSetName().trim();
    if (!name) return 'Name the feature set.';
    if (!isIdentifier(name))
      return 'A feature set name is a short identifier (letters, digits, _ and -).';
    if (this.model().featureSets.some((f) => f.name === name))
      return `A feature set ${name} exists.`;
    if (!this.newSetOutputs().length) return 'Choose at least one output of the feature program.';
    if (this.model().featureSets.length >= 4) return 'A study has at most 4 feature sets.';
    return null;
  });
  readonly chosenEnsembleSet = signal<string | null>(null);
  readonly ensembleSet = computed(() => {
    const sets = this.model().featureSets.map((f) => f.name);
    const c = this.chosenEnsembleSet();
    return c && sets.includes(c) ? c : (sets[0] ?? '');
  });
  readonly ensembleProblems = computed(() =>
    newEnsembleProblems(this.model(), this.marked(), this.ensembleSet()),
  );

  readonly width = computed(() => {
    const cols = (this.graph()?.nodes ?? []).reduce((m, n) => Math.max(m, n.column), 0);
    return PAD * 2 + cols * COL_W + NODE_W;
  });
  readonly height = computed(() => {
    const rows = (this.graph()?.nodes ?? []).reduce((m, n) => Math.max(m, n.row), 0);
    return PAD * 2 + 18 + (rows + 1) * ROW_H;
  });
  readonly edgePaths = computed(() => {
    const g = this.graph();
    if (!g) return [];
    const at = new Map(g.nodes.map((n) => [n.id, n]));
    const sel = this.selectedId();
    return g.edges.flatMap((e, i) => {
      const a = at.get(e.from);
      const b = at.get(e.to);
      if (!a || !b) return [];
      let d: string;
      if (a.column === b.column) {
        const x0 = this.x(a.column);
        const y0 = this.y(a.row) + NODE_H / 2;
        const y1 = this.y(b.row) + NODE_H / 2;
        d = `M ${x0} ${y0} C ${x0 - 18} ${y0}, ${x0 - 18} ${y1}, ${x0} ${y1}`;
      } else {
        const [l, r] = a.column < b.column ? [a, b] : [b, a];
        const x0 = this.x(l.column) + NODE_W;
        const y0 = this.y(l.row) + NODE_H / 2;
        const x1 = this.x(r.column);
        const y1 = this.y(r.row) + NODE_H / 2;
        const mx = (x0 + x1) / 2;
        d = `M ${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
      }
      return [{ key: `${e.from}>${e.to}#${i}`, d, hot: e.from === sel || e.to === sel }];
    });
  });

  x(column: number): number {
    return PAD + column * COL_W;
  }

  y(row: number): number {
    return PAD + 18 + row * ROW_H;
  }

  columnUsed(c: number): boolean {
    return (this.graph()?.nodes ?? []).some((n) => n.column === c);
  }

  testKey(n: GraphNode): string {
    return n.key ? `${n.kind}-${n.key}` : n.id.replace(/[^A-Za-z0-9_-]/g, '-');
  }

  ariaLabel(n: GraphNode): string {
    const c = this.graph() ? connectionsOf(this.graph()!, n.id) : { into: [], out: [] };
    return [
      n.label,
      n.detail,
      n.sourceOnly ? 'source-only: opens the source' : '',
      n.badges.join(', '),
      `fed by ${c.into.length}, feeds ${c.out.length}`,
    ]
      .filter(Boolean)
      .join('. ');
  }

  connectionsFor(id: string): { into: string[]; out: string[] } {
    const g = this.graph();
    return g ? connectionsOf(g, id) : { into: [], out: [] };
  }

  learnerBlock(learnerId: string): string | null {
    return learnerRemovalBlock(this.model(), learnerId);
  }

  featureSetBlock(name: string): string | null {
    return featureSetRemovalBlock(this.model(), name);
  }

  isMember(members: readonly string[], learnerId: string): boolean {
    const ids = this.model().learners.map((l) => l.learnerId);
    return members.some((m) => memberLearner(m, ids) === learnerId);
  }

  select(n: GraphNode): void {
    this.selectedId.set(n.id);
    this.focusRequest.set(n.id);
    this.memberProblem.set(null);
  }

  open(n: GraphNode): void {
    this.select(n);
    this.openNode.emit(n.open);
  }

  onKey(e: KeyboardEvent, n: GraphNode): void {
    const g = this.graph();
    if (!g) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.open(n);
      return;
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      this.select(n);
      if (n.kind === 'learner' && n.key && !this.readOnly()) this.toggleMark(n.key);
      return;
    }
    const next = moveFocus(g, n.id, e.key);
    if (next === null) return;
    e.preventDefault();
    this.focusRequest.set(next);
    this.selectedId.set(next);
    queueMicrotask(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-graph-node="${attrValue(next)}"]`)
        ?.focus(),
    );
  }

  toggleMark(learnerId: string): void {
    this.marked.update((m) =>
      m.includes(learnerId) ? m.filter((x) => x !== learnerId) : [...m, learnerId],
    );
  }

  // ── Edits (all through study-edits.ts: byte-preserving span edits) ─────────

  private emit(text: string, label: string): void {
    if (text !== this.model().text) this.edit.emit({ text, label });
  }

  addLearnerOfType(): void {
    const type = this.newType();
    if (!type || this.readOnly()) return;
    const id = uniqueId(
      type.toLowerCase(),
      this.model().learners.map((l) => l.learnerId),
    );
    this.emit(addLearner(this.model().text, { id, type }), `Add learner ${id} (graph)`);
  }

  removeLearnerAt(n: GraphNode): void {
    if (n.index === null || !n.key || this.learnerBlock(n.key) || this.readOnly()) return;
    this.marked.update((m) => m.filter((x) => x !== n.key));
    this.selectedId.set(null);
    this.emit(removeLearner(this.model().text, n.index), `Remove learner ${n.key} (graph)`);
  }

  toggleOutput(o: string, on: boolean): void {
    this.newSetOutputs.update((s) =>
      on ? [...s.filter((x) => x !== o), o] : s.filter((x) => x !== o),
    );
  }

  addSet(): void {
    if (this.newSetProblem() || this.readOnly()) return;
    const name = this.newSetName().trim();
    this.emit(
      addFeatureSet(this.model().text, name, this.newSetOutputs()),
      `Add feature set ${name} (graph)`,
    );
    this.newSetName.set('');
    this.newSetOutputs.set([]);
  }

  removeSet(name: string): void {
    if (this.featureSetBlock(name) || this.readOnly()) return;
    this.selectedId.set(null);
    this.emit(removeFeatureSet(this.model().text, name), `Remove feature set ${name} (graph)`);
  }

  setEnsembleSet(index: number, featureSet: string): void {
    if (this.readOnly()) return;
    this.emit(
      setEnsembleField(this.model().text, index, 'featureSet', featureSet),
      'Change an ensemble feature set (graph)',
    );
  }

  toggleMember(index: number, members: readonly string[], learnerId: string, on: boolean): void {
    if (this.readOnly()) return;
    const ids = this.model().learners.map((l) => l.learnerId);
    const next = on
      ? [...members, learnerId]
      : members.filter((m) => memberLearner(m, ids) !== learnerId);
    if (next.length < 2) {
      this.memberProblem.set(
        'An ensemble keeps at least two members: remove the ensemble instead.',
      );
      return;
    }
    if (next.length > 8) {
      this.memberProblem.set('An ensemble has at most 8 members.');
      return;
    }
    this.memberProblem.set(null);
    this.emit(
      setEnsembleField(this.model().text, index, 'members', next),
      `${on ? 'Add' : 'Remove'} ensemble member ${learnerId} (graph)`,
    );
  }

  addEnsembleOfMarked(): void {
    if (this.ensembleProblems().length || this.readOnly()) return;
    const id = uniqueId(
      'blend',
      this.model().ensembles.map((e) => e.ensembleId),
    );
    this.emit(
      addEnsemble(this.model().text, {
        id,
        featureSet: this.ensembleSet(),
        members: [...this.marked()],
      }),
      `Add ensemble ${id} (graph)`,
    );
    this.marked.set([]);
  }

  removeEnsembleAt(index: number): void {
    if (this.readOnly()) return;
    this.selectedId.set(null);
    this.emit(removeEnsemble(this.model().text, index), 'Remove an ensemble (graph)');
  }
}
