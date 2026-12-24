import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  count,
  num,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SdExportComponent } from '../../components/sd-export/sd-export.component';
import { decisionsOption, decisionsTable } from '../../model/sd-charts';
import {
  KIND_LABELS,
  SLOT_KINDS,
  capabilityOn,
  combinations,
  defKey,
  findDef,
  lockOf,
  parseMetrics,
  whyUnavailable,
  windowFromDates,
  withBlock,
  withLock,
  type LockChoice,
} from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import { SdContextService } from '../../services/sd-context.service';
import type {
  DiscoveryRuleDesignDto,
  LockVerdict,
  RuleBlock,
  RuleBlockDefinition,
  RuleBuildResult,
  RuleCatalogue,
  RuleDesign,
  RuleExecution,
} from '../../types/sd.types';

/** Kinds a design needs at least one of to be emittable (plan §5.1). */
const REQUIRED_KINDS = ['Trigger', 'Order', 'Invalidation', 'Exit'];

function verdictState(v: LockVerdict): RkState {
  return v.verdict === 'Held'
    ? { tone: 'ok', label: 'Lock held' }
    : v.verdict === 'SplitOffered'
      ? { tone: 'warn', label: 'Split offered' }
      : { tone: 'bad', label: 'Lock violated' };
}

/**
 * The rule builder (`/research-studio/builder/:designId`, vision §3.2 "Shape the strategy", plan §5.19): block slots for
 * context, setup, trigger, order, invalidation, exit and time limit (then feature/model and sizing), each with a pin
 * (semantic lock — weaker: its own statements stay, what it reads may change) or a lock (dependency: nothing it reads may
 * change); the exact stored Pine beside them (the selected block highlighted from the source's own `// @sd-block`
 * markers); representative decisions from an isolated development evaluation on a chosen window; the combinations
 * derived from the catalogue ranges; and why an incompatible block is unavailable (the engine's `unavailable` list). A block change or a lock change is a NEW revision (`POST designs/{id}/revisions`,
 * sd.build) — parameters take the catalogue's defaults, the builder never chooses a number. Source-only nodes are shown
 * verbatim and never rewritten.
 */
@Component({
  selector: 'app-sd-builder',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    SdExportComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="5" label="Loading the design…" />
        <rk-skeleton shape="table" [count]="8" />
      </div>
    } @else if (!state().data) {
      <div class="panel__head">
        <h2>Rule design #{{ designId() }}</h2>
        <app-refresh-button [refreshing]="false" (refresh)="load()" />
      </div>
      <rk-state
        [panel]="state()"
        emptyText="The engine returned nothing for this design."
        (retry)="load()"
      />
    }

    @if (state().data; as dto) {
      @let d = draft() ?? dto.design;
      <rk-page-shell
        [eyebrow]="
          'Rule design #' +
          dto.designId +
          ' · ' +
          dto.design.symbol +
          ' ' +
          dto.design.chartTimeframe +
          ' · ' +
          dto.design.side
        "
        [title]="
          dto.design.templateKey ? 'Template ' + dto.design.templateKey : 'Design #' + dto.designId
        "
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Design at a glance"
        [asOf]="readAt()"
        [source]="'strategy-discovery/designs/' + dto.designId + ' · ' + dto.catalogueVersion"
        testId="sd-builder"
      >
        <ng-container rkStatus>
          <span data-testid="sd-builder-status"><rk-chip [state]="statusChip()" /></span>
          @if (dto.importedFromSourceHash) {
            <rk-chip
              tone="warn"
              label="Adaptation of an import"
              [hint]="
                dto.adaptation?.equivalent
                  ? 'Its trades reproduce the original’s.'
                  : 'Not equivalent until its trades reproduce the original’s.'
              "
            />
            @if (dto.adaptation?.equivalent) {
              <rk-chip tone="ok" label="Proven equivalent" size="sm" />
            }
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="false" (refresh)="load()" />
          @if (dto.parentDesignId) {
            <a
              class="btn btn-sm"
              [routerLink]="[
                '/research-studio/builder',
                dto.designId,
                'compare',
                dto.parentDesignId,
              ]"
              data-testid="sd-builder-compare"
              >Compare with the parent</a
            >
          }
        </ng-container>
        <p rkLede class="lede">
          Pick a block for each slot and pin or lock what must not change; the search varies the
          rest. The Pine shown is the <strong>exact stored source</strong> — the bytes that are
          backtested, downloaded and handed off.
        </p>

        <ng-container rkNotice>
          @if (editBlock(); as why) {
            <p class="notice notice--info" role="status" data-testid="sd-builder-readonly">
              <span>Read only: {{ why }}</span>
            </p>
          }
          @if (dirty()) {
            <div class="notice notice--warn" role="status" data-testid="sd-builder-dirty">
              <span
                >{{ changeCount() }} unsaved change(s). Saving creates a new revision; this one is
                never modified.</span
              >
              <span class="toolbar push">
                <rk-confirm-action
                  label="Save as new revision"
                  title="Save these changes as a new revision?"
                  summary="The engine validates, emits, compiles and stores the new design, and checks every lock of this one against it."
                  [changes]="changeList()"
                  [unchanged]="[
                    'This revision, its source and its evaluations stay as they are.',
                    'No campaign, strategy or account changes.',
                  ]"
                  undo="Keep using this revision; a revision is never deleted."
                  variant="primary"
                  [busy]="saving()"
                  busyLabel="Saving…"
                  testId="sd-builder-save"
                  (confirmed)="save()"
                />
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="discard()"
                  data-testid="sd-builder-discard"
                >
                  Discard
                </button>
              </span>
            </div>
          }
          @if (build(); as b) {
            <div
              class="notice"
              [class]="'notice notice--' + (b.designId && !b.problems.length ? 'ok' : 'warn')"
              role="status"
              data-testid="sd-builder-built"
            >
              <span>
                @if (b.designId) {
                  New revision
                  <a [routerLink]="['/research-studio/builder', b.designId]"
                    >design #{{ b.designId }}</a
                  >
                  {{ b.sourceHash ? '· source ' + sha(b.sourceHash) : '' }}.
                } @else {
                  Refused: no revision was stored.
                }
                @for (p of b.problems; track $index) {
                  <br /><code>{{ p.code }}</code> {{ p.blockId }} — {{ p.message }}
                }
                @for (l of b.locks; track l.blockId) {
                  <br />{{ verdictLabel(l) }} {{ l.blockId
                  }}{{ l.changedSymbols.length ? ': ' + l.changedSymbols.join(', ') : ''
                  }}{{ l.splitProposal ? ' — ' + l.splitProposal : '' }}
                }
              </span>
            </div>
          }
          @if (saveError(); as e) {
            <p class="notice notice--bad" role="alert">
              <span>{{ e }}</span>
            </p>
          }
        </ng-container>

        <div class="builder">
          <rk-section
            title="Blocks"
            [count]="d.blocks.length"
            countNoun="blocks"
            testId="sd-builder-slots"
          >
            <div class="slots">
              @for (kind of slotKinds; track kind) {
                @let blocks = blocksOf(d, kind);
                @for (b of blocks; track b.id) {
                  @let def = defOf(b.catalogueKey);
                  <div
                    class="slot"
                    [class.active]="activeBlock() === b.id"
                    [attr.data-testid]="'sd-slot-' + b.id"
                  >
                    <div class="slot__head">
                      <span class="slot__kind">{{ kindLabel(kind) }}</span>
                      <h4>
                        <button
                          type="button"
                          class="link-btn"
                          (click)="activeBlock.set(b.id)"
                          title="Highlight it in the source"
                        >
                          {{ def?.title ?? b.catalogueKey }}
                        </button>
                      </h4>
                      <code class="small">{{ b.catalogueKey }}</code>
                      @if (verdictOf(b.id); as v) {
                        <rk-chip
                          [state]="vState(v)"
                          size="sm"
                          [hint]="v.changedSymbols.join(', ') || null"
                        />
                      }
                      <span class="seg push" role="group" [attr.aria-label]="'Lock for ' + b.id">
                        @for (o of lockOptions; track o.value) {
                          <button
                            type="button"
                            [attr.aria-pressed]="lockOf(d, b.id) === o.value"
                            [disabled]="!!editBlock()"
                            [title]="o.hint"
                            [attr.data-testid]="'sd-lock-' + b.id + '-' + o.value"
                            (click)="setLock(b.id, o.value)"
                          >
                            {{ o.label }}
                          </button>
                        }
                      </span>
                    </div>
                    @if (def) {
                      <p class="side">{{ def.plainLanguage }}</p>
                    }
                    @if (lockOf(d, b.id) === 'Semantic') {
                      <p class="side tone-warn">
                        Pinned (semantic only — weaker): its own statements cannot change, but what
                        it reads can.
                      </p>
                    }
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Parameters of ' + b.id + ' table'"
                    >
                      <table class="rk-table">
                        <caption class="sr-only">
                          Parameters of
                          {{
                            b.id
                          }}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Parameter</th>
                            <th scope="col" class="num">Value</th>
                            <th scope="col" class="num">Range</th>
                            <th scope="col">Searched</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (p of b.parameters; track p.id) {
                            <tr>
                              <th scope="row">
                                <code>{{ p.id }}</code>
                                <div class="cell-sub">
                                  {{ p.kind }}{{ p.unit !== 'None' ? ' · ' + p.unit : ''
                                  }}{{ p.sharedWith ? ' · shared with ' + p.sharedWith : '' }}
                                </div>
                              </th>
                              <td class="num">
                                {{ p.value ?? p.range.default
                                }}{{
                                  p.value === null || p.value === p.range.default
                                    ? ' (default)'
                                    : ''
                                }}
                              </td>
                              <td class="num">
                                {{
                                  p.range.choices?.length
                                    ? p.range.choices!.join(' / ')
                                    : p.range.min + ' – ' + p.range.max + ' step ' + p.range.step
                                }}
                              </td>
                              <td>{{ p.searchable ? 'yes' : 'fixed' }}</td>
                            </tr>
                          } @empty {
                            <tr>
                              <td colspan="4" class="muted">No parameters.</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                    <p class="cell-sub">
                      {{ b.timeframe }} · known {{ availabilityText(b.availability) }} · needs
                      {{ b.history.bars }} bars of {{ b.history.timeframe }} ({{
                        b.history.reason
                      }})
                      @if (b.execution; as x) {
                        · fill {{ x.earliestFill
                        }}{{ x.levelExcludesCurrentBar ? ' · level excludes the current bar' : ''
                        }}{{ x.expiryBars ? ' · expires after ' + x.expiryBars + ' bars' : '' }}
                      }
                      @if (b.inputs.length) {
                        · reads {{ b.inputs.join(', ') }}
                      }
                    </p>
                    <details (toggle)="activeBlock.set(b.id)">
                      <summary class="small">
                        Other {{ kindLabel(kind).toLowerCase() }} blocks
                      </summary>
                      <ul class="alts" [attr.data-testid]="'sd-alts-' + b.id">
                        @for (alt of alternatives(kind, b); track alt.def.key) {
                          <li>
                            <strong>{{ alt.def.title }}</strong>
                            <code class="small">{{ alt.key }}</code>
                            @if (alt.reasons.length) {
                              <span
                                class="why"
                                [attr.data-testid]="'sd-why-' + b.id + '-' + alt.key"
                              >
                                Unavailable: {{ alt.reasons.join(' ')
                                }}{{ alt.source === 'catalogue' ? ' (from the catalogue)' : '' }}
                              </span>
                            } @else {
                              <button
                                type="button"
                                class="btn btn-sm"
                                [disabled]="!!editBlock()"
                                [attr.data-testid]="'sd-use-' + b.id + '-' + alt.key"
                                (click)="useBlock(b.id, alt.def)"
                              >
                                Use
                              </button>
                            }
                          </li>
                        } @empty {
                          <li class="muted">
                            The catalogue has no other {{ kindLabel(kind).toLowerCase() }} block.
                          </li>
                        }
                      </ul>
                    </details>
                  </div>
                } @empty {
                  @if (holeOf(d, kind); as h) {
                    <div class="slot" [attr.data-testid]="'sd-hole-' + h.id">
                      <div class="slot__head">
                        <span class="slot__kind">{{ kindLabel(kind) }}</span>
                        <h4>Template hole</h4>
                      </div>
                      <p class="side">
                        The search fills it from:
                        {{ h.allowedCatalogueKeys.join(', ') || 'nothing allowed' }}.
                      </p>
                    </div>
                  } @else {
                    <div class="slot" [attr.data-testid]="'sd-empty-' + kind">
                      <div class="slot__head">
                        <span class="slot__kind">{{ kindLabel(kind) }}</span>
                        <span class="muted small">no block</span>
                        @if (required(kind)) {
                          <rk-chip tone="warn" label="Required to emit" size="sm" />
                        }
                      </div>
                    </div>
                  }
                }
              }
            </div>
          </rk-section>

          <rk-section title="Generated Pine" [hint]="sourceHint()" testId="sd-builder-source">
            <div rkToolbar class="toolbar">
              @if (dto.sourceHash) {
                <rk-chip
                  kind="fact"
                  [mono]="true"
                  size="sm"
                  [label]="'sha256 ' + sha(dto.sourceHash)"
                  [hint]="dto.sourceHash"
                />
              }
            </div>
            @if (dto.emittedSource) {
              <pre
                class="src"
                tabindex="0"
                role="region"
                aria-label="Generated Pine source"
                data-testid="sd-source"
              ><code>@for (line of sourceLines(); track $index) {<span [class.hl]="line.hl"><span class="ln">{{ $index + 1 }}</span>{{ line.text }}
</span>}</code></pre>
            } @else {
              <rk-state
                status="empty"
                emptyText="No source: the design was refused before emission (see the problems below)."
              />
            }
            <div style="margin-top: 8px">
              <app-sd-export [design]="dto" [canBuild]="ctx.canBuild()" />
            </div>
          </rk-section>
        </div>

        <div class="pair">
          <rk-section title="Combinations to search" testId="sd-builder-combinations">
            @let comb = combos();
            <p class="big" data-testid="sd-combinations">{{ n(comb.total) }}</p>
            <p class="side">
              Derived from the catalogue ranges this design carries: the unlocked, searchable
              parameters and the template holes multiplied together (the engine sends no estimate).
              Locking a block removes its factors. The campaign's caps bound the attempts actually
              made.
            </p>
            <ul class="list small">
              @for (f of comb.factors; track f.label) {
                <li>
                  <code>{{ f.label }}</code> × {{ f.values }}
                </li>
              } @empty {
                <li class="muted">Nothing is searchable: every block is locked or fixed.</li>
              }
            </ul>
          </rk-section>

          <rk-section title="Representative decisions" testId="sd-builder-decisions">
            <div class="toolbar">
              <label class="small"
                >From (UTC)
                <input
                  class="input"
                  type="date"
                  [ngModel]="evalFrom()"
                  (ngModelChange)="evalFrom.set($event)"
                  data-testid="sd-eval-from"
              /></label>
              <label class="small"
                >To (UTC)
                <input
                  class="input"
                  type="date"
                  [ngModel]="evalTo()"
                  (ngModelChange)="evalTo.set($event)"
                  data-testid="sd-eval-to"
              /></label>
              <rk-confirm-action
                label="Run a development evaluation"
                title="Run an isolated development evaluation?"
                [summary]="evalSummary()"
                [changes]="[
                  'The evaluation is recorded as a counted trial in this design’s family (every SD evaluation is an attempt).',
                  'Compute is charged to your organisation’s allowance.',
                ]"
                [unchanged]="[
                  'No holdout or unspent history is touched; no strategy or account changes.',
                ]"
                undo="The trial stays counted."
                [disabled]="!!editBlock() || !dto.emittedSource || !!evalProblem()"
                [busy]="evaluating()"
                busyLabel="Evaluating…"
                testId="sd-builder-evaluate"
                (confirmed)="evaluate()"
              />
            </div>
            @if ((evalFrom() || evalTo()) && evalProblem(); as p) {
              <p class="side tone-warn" data-testid="sd-eval-problem">{{ p }}</p>
            } @else if (!evalFrom() && !evalTo()) {
              <p class="side">
                Choose a development window (UTC, at most 3,660 days). The purpose is fixed to
                development by the engine; never use a window you mean to confirm on.
              </p>
            }
            @if (execution(); as ex) {
              <rk-mini-chart
                title="Fills on the development window"
                unit="price"
                [note]="windowNote(ex)"
                [options]="decisionsOptions()"
                [table]="decisionsTableOf(ex)"
                [emptyMessage]="ex.fills.length ? null : 'No fill on the development window.'"
              />
              <p class="side" data-testid="sd-builder-exec">
                {{ cnt(ex.signals.length, 'signal') }} · {{ cnt(ex.fills.length, 'fill') }} ·
                {{ n(ex.computeSeconds) }} s compute · data {{ sha(ex.dataHash) }} · engine
                {{ ex.engineVersion }} · cost model {{ ex.costModelKey }}
              </p>
              @if (metrics(ex); as m) {
                <p class="side">Development metrics: {{ m }}</p>
              }
            } @else {
              <p class="m0 muted">
                No evaluation in this session. The engine does not keep one with the design: running
                one shows the decisions the stored source makes on the chosen window.
              </p>
            }
            @if (evalError(); as e) {
              <p class="notice notice--bad" role="alert">
                <span>{{ e }}</span>
              </p>
            }
          </rk-section>
        </div>

        <div class="pair">
          <rk-section
            title="Problems"
            [count]="dto.problems.length"
            countNoun="problems"
            [tone]="dto.problems.length ? 'bad' : null"
            testId="sd-builder-problems"
          >
            <ul class="list">
              @for (p of dto.problems; track $index) {
                <li>
                  <code>{{ p.code }}</code> <strong>{{ p.blockId }}</strong> — {{ p.message }}
                </li>
              } @empty {
                <li class="muted">
                  None: units, ranges, history, timing and bounded loss all check.
                </li>
              }
            </ul>
          </rk-section>
          <rk-section
            title="Lock verdicts against the parent"
            [hint]="verdictSource()"
            testId="sd-builder-verdicts"
          >
            <ul class="list">
              @for (v of verdicts() ?? []; track v.blockId) {
                <li>
                  <rk-chip [state]="vState(v)" size="sm" /> <code>{{ v.blockId }}</code>
                  @if (v.changedSymbols.length) {
                    — changed {{ v.changedSymbols.join(', ') }}
                  }
                  @if (v.splitProposal) {
                    <div class="cell-sub">Split offered: {{ v.splitProposal }}</div>
                  }
                </li>
              } @empty {
                <li class="muted">
                  {{
                    !dto.parentDesignId
                      ? 'No parent: nothing to check.'
                      : verdicts()
                        ? 'No lock to check.'
                        : 'A compiled revision keeps no verdicts: they come back when a revision is saved (every lock held, or the revision would have been refused).'
                  }}
                </li>
              }
            </ul>
            <p class="side">
              Locks are proven on the bound tree, not on the text; a lock that cannot be proved is a
              refusal.
            </p>
          </rk-section>
        </div>

        @if (dto.sourceOnlyNodes.length) {
          <rk-section
            title="Source-only nodes"
            [count]="dto.sourceOnlyNodes.length"
            countNoun="nodes"
            hint="Kept byte for byte; visual editing never rewrites them."
            testId="sd-builder-source-only"
          >
            @for (node of dto.sourceOnlyNodes; track $index) {
              <p class="m0 small">
                <rk-chip
                  [tone]="node.status === 'Unsupported' ? 'bad' : 'warn'"
                  [label]="node.status"
                  size="sm"
                />
                lines {{ node.startLine }}–{{ node.endLine
                }}{{ node.blockId ? ' · ' + node.blockId : '' }} — {{ node.reason }}
              </p>
              <pre class="pre">{{ node.exactText }}</pre>
            }
          </rk-section>
        }
      </rk-page-shell>
    }
  `,
})
export class SdBuilderPageComponent implements OnInit {
  readonly ctx = inject(SdContextService);
  private readonly api = inject(SdApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService);

  readonly slotKinds = SLOT_KINDS;
  readonly lockOf = lockOf;
  readonly lockOptions: { value: LockChoice; label: string; hint: string }[] = [
    { value: 'none', label: 'Free', hint: 'The search may change this block.' },
    {
      value: 'Semantic',
      label: 'Pin',
      hint: 'Semantic lock (weaker): its own statements stay; what it reads may change.',
    },
    {
      value: 'Dependency',
      label: 'Lock',
      hint: 'Dependency lock: nothing it reads may change either.',
    },
  ];

  readonly designId = signal(0);
  readonly state = signal<PanelState<DiscoveryRuleDesignDto>>(LOADING);
  readonly catalogue = signal<PanelState<RuleCatalogue>>(IDLE);
  readonly readAt = signal<string | null>(null);
  readonly draft = signal<RuleDesign | null>(null);
  readonly changes = signal<string[]>([]);
  readonly activeBlock = signal<string | null>(null);
  readonly saving = signal(false);
  readonly build = signal<RuleBuildResult | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly evaluating = signal(false);
  readonly evaluation = signal<RuleExecution | null>(null);
  readonly evalError = signal<string | null>(null);
  readonly evalFrom = signal('');
  readonly evalTo = signal('');
  readonly evalWindow = computed(() => windowFromDates(this.evalFrom(), this.evalTo()));
  readonly evalProblem = computed(() => {
    const w = this.evalWindow();
    return 'problem' in w ? w.problem : null;
  });
  readonly evalSummary = computed(
    () =>
      `The exact stored source runs on ${this.evalFrom() || '…'} → ${this.evalTo() || '…'} (UTC), as development data only.`,
  );

  /** Lock verdicts: the last save's (build response), else a refused revision's stored ones; null = none kept. */
  readonly verdicts = computed<LockVerdict[] | null>(
    () => this.build()?.locks ?? this.state().data?.refusal?.locks ?? null,
  );
  readonly verdictSource = computed(() =>
    this.build()
      ? 'From the revision just saved.'
      : this.state().data?.refusal
        ? 'Stored with this refused revision.'
        : 'Verdicts come back on the save that creates a revision.',
  );

  readonly dirty = computed(() => this.draft() !== null);
  readonly changeCount = computed(() => this.changes().length);
  readonly changeList = computed(() => this.changes());

  readonly editBlock = computed<string | null>(() => {
    if (!this.ctx.canBuild()) return 'editing needs the permission sd.build.';
    if (!capabilityOn(this.ctx.settings(), 'builderEnabled'))
      return 'the rule builder is switched off (StrategyDiscoveryOptions:BuilderEnabled).';
    return null;
  });

  readonly statusChip = computed<RkState>(() => {
    const s = this.state().data?.status;
    return s === 'Compiled'
      ? { tone: 'ok', label: 'Compiled' }
      : s === 'Refused'
        ? { tone: 'bad', label: 'Refused' }
        : { tone: 'neutral', label: s ?? 'Unknown' };
  });

  readonly execution = computed(() => this.evaluation());
  readonly decisionsOptions = computed(() => {
    const ex = this.execution();
    return ex ? decisionsOption(ex, this.theme.theme() === 'dark') : {};
  });

  readonly combos = computed(() => {
    const dto = this.state().data!;
    const d = this.draft() ?? dto.design;
    return combinations(d);
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const t: RkCrumb[] = [];
    if (d.campaignId)
      t.push({
        kind: 'Campaign',
        label: `#${d.campaignId}`,
        route: ['/research-studio/campaigns', d.campaignId],
      });
    if (d.parentDesignId)
      t.push({
        kind: 'Parent design',
        label: `#${d.parentDesignId}`,
        route: ['/research-studio/builder', d.parentDesignId],
      });
    t.push({ kind: 'Design', label: `#${d.designId}` });
    return t;
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    return [
      { label: 'Design hash', value: shortSha(d.designHash, 12), mono: true, hint: d.designHash },
      {
        label: 'Configuration hash',
        value: d.configurationHash ? shortSha(d.configurationHash, 12) : null,
        mono: true,
        hint: d.configurationHash ?? undefined,
        empty: 'not compiled',
      },
      { label: 'Emitter', value: d.emitterVersion, aside: d.catalogueVersion },
      {
        label: 'Compiler',
        value: d.compilerVersion,
        aside: d.languageVersion ?? undefined,
        empty: 'not compiled',
      },
      { label: 'Created (UTC)', value: utcStamp(d.createdAtUtc), aside: d.createdByActor },
      {
        label: 'Tree hash',
        value: shortSha(d.treeHash, 12),
        mono: true,
        hint: 'Cosmetic rewrites share it',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const dto = this.state().data;
    if (!dto) return [];
    const d = this.draft() ?? dto.design;
    const locked = d.blocks.filter((b) => lockOf(d, b.id) !== 'none').length;
    const verdicts = this.verdicts();
    const violated = (verdicts ?? []).filter((v) => v.verdict === 'Violated').length;
    return [
      { label: 'Blocks', value: d.blocks.length, caption: `${d.holes.length} template holes` },
      { label: 'Pinned or locked', value: locked, caption: `of ${d.blocks.length} blocks` },
      {
        label: 'Combinations',
        value: num(this.combos().total),
        caption: 'derived from the catalogue ranges',
      },
      {
        label: 'Problems',
        value: dto.problems.length,
        caption: 'SD1xxx model · SD2xxx timing · SD3xxx lock · SD4xxx emit',
        tone: dto.problems.length ? 'bad' : undefined,
      },
      {
        label: 'Locks violated',
        value: verdicts ? violated : null,
        caption: dto.parentDesignId ? 'against the parent' : 'no parent',
        tone: violated ? 'bad' : undefined,
      },
    ];
  });

  readonly sourceLines = computed(() => {
    const d = this.state().data;
    const src = d?.emittedSource ?? '';
    const span = this.activeBlock() ? d?.blockSpans[this.activeBlock()!] : null;
    return src
      .split('\n')
      .map((text, i) => ({ text, hl: !!span && i + 1 >= span.startLine && i + 1 <= span.endLine }));
  });

  readonly sourceHint = computed(() => {
    const d = this.state().data;
    if (this.dirty())
      return 'The source of THIS revision. Your unsaved changes produce new source when saved.';
    if (this.activeBlock() && d?.emittedSource && !d.blockSpans[this.activeBlock()!])
      return 'The source has no block marker for the selected block, so nothing is highlighted.';
    return 'Read only. LF line endings, formatted, //@version=6; no timestamp in the header.';
  });

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('designId'));
    this.designId.set(Number.isSafeInteger(id) && id > 0 ? id : 0);
    this.load();
    this.loadCatalogue();
  }

  load(): void {
    if (!this.designId()) return;
    this.state.update((s) => (s.data ? s : LOADING));
    this.api.design(this.designId()).subscribe({
      next: (r) => {
        this.state.set(envelopeState(r, 'The engine refused the design.', () => false));
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => this.state.set(failureState(e, 'The design could not be read.')),
    });
  }

  private loadCatalogue(): void {
    this.catalogue.set(LOADING);
    this.api.catalogue().subscribe({
      next: (r) =>
        this.catalogue.set(envelopeState(r, 'The engine refused the catalogue.', () => false)),
      error: (e) => this.catalogue.set(failureState(e)),
    });
  }

  blocksOf(d: RuleDesign, kind: string): RuleBlock[] {
    return d.blocks
      .filter((b) => b.kind === kind)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  holeOf(d: RuleDesign, kind: string) {
    return d.holes.find((h) => h.kind === kind) ?? null;
  }
  defOf(key: string): RuleBlockDefinition | null {
    return findDef(this.catalogue().data, key);
  }
  required(kind: string): boolean {
    return REQUIRED_KINDS.includes(kind);
  }
  kindLabel(k: string): string {
    return KIND_LABELS[k] ?? k;
  }
  verdictOf(blockId: string): LockVerdict | null {
    return this.verdicts()?.find((v) => v.blockId === blockId) ?? null;
  }
  vState(v: LockVerdict): RkState {
    return verdictState(v);
  }
  verdictLabel(v: LockVerdict): string {
    return verdictState(v).label;
  }

  alternatives(kind: string, slot: RuleBlock) {
    const cat = this.catalogue().data;
    const dto = this.state().data;
    if (!cat || !dto) return [];
    const d = this.draft() ?? dto.design;
    return cat.blocks
      .filter((def) => def.kind === kind && defKey(def) !== slot.catalogueKey)
      .map((def) => ({ def, key: defKey(def), ...whyUnavailable(dto, d, slot, def, cat) }));
  }

  setLock(blockId: string, choice: LockChoice): void {
    if (this.editBlock()) return;
    const base = this.draft() ?? this.state().data!.design;
    const before = lockOf(base, blockId);
    if (before === choice) return;
    this.draft.set(withLock(base, blockId, choice));
    this.changes.update((c) => [
      ...c,
      `${blockId}: ${this.lockWord(before)} → ${this.lockWord(choice)}`,
    ]);
    this.build.set(null);
  }

  useBlock(blockId: string, def: RuleBlockDefinition): void {
    if (this.editBlock()) return;
    const base = this.draft() ?? this.state().data!.design;
    const before = base.blocks.find((b) => b.id === blockId)?.catalogueKey ?? '';
    this.draft.set(withBlock(base, blockId, def));
    this.changes.update((c) => [
      ...c,
      `${blockId}: ${before} → ${defKey(def)} (parameters at the catalogue defaults)`,
    ]);
    this.activeBlock.set(blockId);
    this.build.set(null);
  }

  discard(): void {
    this.draft.set(null);
    this.changes.set([]);
  }

  save(): void {
    const d = this.draft();
    if (!d || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.revise(this.designId(), d).subscribe({
      next: (r) => {
        this.saving.set(false);
        if (r.data) {
          this.build.set(r.data);
          if (r.data.designId) this.discard();
        } else this.saveError.set(r.message || 'The engine refused the revision.');
      },
      error: (e) => {
        this.saving.set(false);
        this.saveError.set(writeFailure(e, 'The revision could not be saved.').message);
      },
    });
  }

  evaluate(): void {
    const w = this.evalWindow();
    if (this.evaluating() || 'problem' in w) return;
    this.evaluating.set(true);
    this.evalError.set(null);
    this.api.evaluate(this.designId(), w).subscribe({
      next: (r) => {
        this.evaluating.set(false);
        if (r.status && r.data) this.evaluation.set(r.data);
        else this.evalError.set(r.message || 'The engine refused the evaluation.');
      },
      error: (e) => {
        this.evaluating.set(false);
        this.evalError.set(writeFailure(e, 'The evaluation could not run.').message);
      },
    });
  }

  availabilityText(a: string): string {
    switch (a) {
      case 'AtBarClose':
        return 'at the bar close';
      case 'CompletedHigherBar':
        return 'from the last completed higher-timeframe bar';
      case 'BeforeSessionStart':
        return 'before the session starts';
      case 'PublishedWithDelay':
        return 'after its publication delay';
      case 'NextBarOpen':
        return 'at the next bar open';
      default:
        return a;
    }
  }
  windowNote(ex: RuleExecution): string {
    return `UTC · ${utcStamp(ex.window.fromUtc, false)} → ${utcStamp(ex.window.toUtc, false)} · ${ex.window.purpose}`;
  }
  decisionsTableOf(ex: RuleExecution) {
    return decisionsTable(ex);
  }
  metrics(ex: RuleExecution): string | null {
    const m = parseMetrics(ex.metricsJson);
    if (!m) return null;
    const keys = Object.keys(m);
    return keys.length ? keys.map((k) => `${k} ${num(m[k], 3)}`).join(' · ') : null;
  }
  lockWord(c: LockChoice): string {
    return c === 'none' ? 'free' : c === 'Semantic' ? 'pinned' : 'locked';
  }
  cnt(n: number, noun: string): string {
    return count(n, noun);
  }
  n(v: number): string {
    return num(v);
  }
  sha(s: string): string {
    return shortSha(s);
  }
}
