import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  num,
  shortSha,
  utcStamp,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';

import { failureState } from '../../../model/panel-state';
import { INTEL } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { RiDeployApiService } from '../../services/ri-deploy-api.service';
import {
  RESEARCH_GENERATION_SOURCE,
  RESEARCH_GENERATION_SOURCE_VALUE,
  type ResearchHandoff,
} from '../../types/ri-deploy.types';
import { RiEntryComponent } from '../ri-entry/ri-entry.component';

/** The generation source a Research Intelligence handoff stamps (FR-21): `ResearchIntelligence` (= 10). */
export const RI_GENERATION_SOURCE = RESEARCH_GENERATION_SOURCE;

export function isResearchIntelligenceSource(source: string | number | null | undefined): boolean {
  if (typeof source === 'number') return source === RESEARCH_GENERATION_SOURCE_VALUE;
  return (
    typeof source === 'string' && source.trim().toLowerCase() === RI_GENERATION_SOURCE.toLowerCase()
  );
}

type Lookup =
  | { status: 'loading' }
  | { status: 'found'; handoff: ResearchHandoff }
  | { status: 'none'; message: string }
  | { status: 'error'; message: string };

/**
 * Research provenance on a strategy's creation record, for strategies the RI candidate handoff created (engine wave C,
 * `GenerationSource = ResearchIntelligence`). Nothing renders for any other strategy or for a person without
 * `intel.read`. `GET handoffs?strategyId=` answers the handoff that created it — confirmation, registration hash,
 * holdout evaluation, question and findings, status, and its FR-23 accountability history — or `-14` when research did
 * not create it (said plainly, not as an error). The research memory is also searched for `strategy:{id}` and the
 * evidence backtest. Inline styles: it sits on the strategy page, whose specs do not resolve `styleUrls`.
 */
/** `handoffs?strategyId=` answers `-14` both when research did not create the strategy and when that handoff is hidden. */
const NO_PROVENANCE =
  'No Research Intelligence handoff you can see created this strategy (research did not create it, or its research is hidden from you).';

@Component({
  selector: 'app-ri-strategy-provenance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkFactGridComponent, RkSectionComponent, RiEntryComponent],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .msg {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .msg.bad {
        color: var(--rk-tone-bad, var(--loss));
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-bottom: 8px;
      }
      .halt {
        margin: 8px 0;
        padding: 6px 10px;
        border-radius: 8px;
        border-left: 3px solid var(--rk-tone-bad);
        background: color-mix(in srgb, var(--rk-tone-bad) var(--rk-tint, 11%), transparent);
        font-size: 12.5px;
      }
      .rk-table-wrap {
        margin-top: 10px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .sub {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
    `,
  ],
  template: `
    @if (show()) {
      <div data-testid="ri-entry-provenance">
        <rk-section
          title="Research provenance"
          [level]="4"
          hint="The Research Intelligence handoff that created this strategy, and how it has done against its registered prediction."
        >
          @switch (lookup().status) {
            @case ('loading') {
              <p role="status" class="msg">Reading the research handoff…</p>
            }
            @case ('none') {
              <p role="status" class="msg" data-testid="ri-provenance-none">
                {{ $any(lookup()).message }}
              </p>
            }
            @case ('error') {
              <p role="alert" class="msg bad" data-testid="ri-provenance-error">
                {{ $any(lookup()).message }}
              </p>
            }
            @case ('found') {
              @let h = $any(lookup()).handoff;
              <div data-testid="ri-provenance-handoff">
                <div class="head">
                  <a [routerLink]="intel + '/deployment'" [queryParams]="{ handoff: h.id }"
                    >Handoff #{{ h.id }}</a
                  >
                  <rk-chip [state]="handoffState(h.status)" size="sm" />
                  @if (h.statusReason) {
                    <span class="sub">{{ h.statusReason }}</span>
                  }
                </div>
                @if (h.haltRequestedAtUtc) {
                  <p class="halt" role="status">
                    <strong>Halt requested</strong> {{ stamp(h.haltRequestedAtUtc) }}
                    @if (h.haltReason) {
                      — {{ h.haltReason }}
                    }
                  </p>
                }
                <rk-fact-grid [facts]="facts()" [columns]="3" />
                <p class="sub" data-testid="ri-provenance-findings">
                  Findings:
                  @for (f of h.findingIds; track f) {
                    <a [routerLink]="[intel, 'findings', f]">finding #{{ f }}</a>
                    @if (!$last) {
                      ·
                    }
                  } @empty {
                    none
                  }
                </p>
              </div>
              @if (accountability().length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Accountability table"
                >
                  <table class="rk-table" data-testid="ri-provenance-accountability">
                    <caption class="sr-only">
                      Accountability: observed results against the registered prediction
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">At (UTC)</th>
                        <th scope="col" class="num">Trades paper / live</th>
                        <th scope="col" class="num">Observed net R / trade</th>
                        <th scope="col" class="num">Predicted interval (R)</th>
                        <th scope="col" class="num">Max drawdown (R) observed / predicted</th>
                        <th scope="col">Verdict</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of accountability(); track a.id) {
                        <tr>
                          <th scope="row">{{ stamp(a.atUtc) }}</th>
                          <td class="num">
                            {{ a.paperTrades }} / {{ a.liveTrades }}
                            <div class="sub">of {{ a.minTrades }} needed</div>
                          </td>
                          <td class="num">
                            {{
                              a.observedNetRPerTrade === null
                                ? 'not enough trades'
                                : r(a.observedNetRPerTrade)
                            }}
                          </td>
                          <td class="num">[{{ r(a.predictionLow) }}, {{ r(a.predictionHigh) }}]</td>
                          <td class="num">
                            {{ r(a.observedMaxDrawdownR) }} /
                            {{
                              a.predictionMaxDrawdownR === null
                                ? 'not predicted'
                                : r(a.predictionMaxDrawdownR)
                            }}
                          </td>
                          <td><rk-chip [state]="verdictState(a.verdict)" size="sm" /></td>
                          <td>
                            <rk-chip [state]="actionState(a.action)" size="sm" />
                            @if (a.reason) {
                              <div class="sub">{{ a.reason }}</div>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="msg" role="status">
                  No accountability record yet — the first comes after the strategy's first trades.
                </p>
              }
            }
          }
        </rk-section>
        @if (strategyId(); as s) {
          <app-ri-entry
            [key]="'strategy:' + s"
            title="Research about this strategy"
            linkKind="Strategy"
            [linkId]="s"
          />
        }
        @if (backtestId(); as b) {
          <app-ri-entry
            [key]="'backtest:' + b"
            title="Research about its evidence backtest"
            linkKind="Backtest"
            [linkId]="b"
          />
        }
      </div>
    }
  `,
})
export class RiStrategyProvenanceComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(RiDeployApiService);
  readonly generationSource = input<string | number | null>(null);
  readonly strategyId = input<number | null>(null);
  readonly backtestId = input<number | null>(null);
  readonly show = computed(
    () =>
      isResearchIntelligenceSource(this.generationSource()) &&
      this.auth.hasPermission('intel.read'),
  );
  readonly lookup = signal<Lookup>({ status: 'loading' });
  /** Newest first. */
  readonly accountability = computed(() => {
    const l = this.lookup();
    return l.status === 'found'
      ? [...(l.handoff.accountability ?? [])].sort((x, y) => y.atUtc.localeCompare(x.atUtc))
      : [];
  });
  private sub: Subscription | null = null;
  readonly intel = INTEL;

  /** Every fact of the handoff the DTO sends, linked where the console has a page. */
  readonly facts = computed<RkFact[]>(() => {
    const l = this.lookup();
    if (l.status !== 'found') return [];
    const h = l.handoff;
    return [
      {
        label: 'Created by',
        value: `${h.agentRole} run #${h.agentRunId}`,
        route: [INTEL, 'agents', h.agentRunId],
        aside: utcStamp(h.createdAtUtc),
      },
      {
        label: 'Question',
        value: h.questionId ? `#${h.questionId}` : null,
        route: h.questionId ? [INTEL, 'questions', h.questionId] : undefined,
        empty: 'none',
      },
      {
        label: 'Programme',
        value: h.programmeId ? `#${h.programmeId}` : null,
        route: h.programmeId ? [INTEL, 'programmes', h.programmeId] : undefined,
        empty: 'none',
      },
      {
        label: 'Confirmation',
        value: `#${h.confirmationId}`,
        aside: `holdout evaluation #${h.holdoutEvaluationId}`,
      },
      {
        label: 'Registration',
        value: `#${h.registrationId}`,
        route: [INTEL, 'freshness'],
        aside: `design ${shortSha(h.registrationDesignHash)}`,
        hint: h.registrationDesignHash,
      },
      {
        label: 'Evidence backtest',
        value: h.initialBacktestRunId ? `#${h.initialBacktestRunId}` : null,
        route: h.initialBacktestRunId ? ['/backtests', h.initialBacktestRunId] : undefined,
        empty: 'none recorded',
      },
      {
        label: 'Model',
        value: h.releaseId ? `release #${h.releaseId}` : null,
        aside: h.bindingId ? `binding #${h.bindingId} (${h.bindingAlias})` : undefined,
        route: h.bindingId ? '/research-studio/bindings' : undefined,
        empty: 'no model release',
      },
      { label: 'Script', value: shortSha(h.scriptHash), mono: true, hint: h.scriptHash },
      {
        label: 'First paper',
        value: h.firstPaperAtUtc ? utcStamp(h.firstPaperAtUtc) : null,
        empty: 'not yet',
      },
      {
        label: 'First live',
        value: h.firstLiveAtUtc ? utcStamp(h.firstLiveAtUtc) : null,
        empty: 'not yet',
      },
      {
        label: 'Strategy (at handoff read)',
        value: h.strategyStatus ?? h.strategyLifecycleStage,
        aside: h.strategyStatus && h.strategyLifecycleStage ? h.strategyLifecycleStage : undefined,
        empty: 'not sent',
      },
      ...(h.retiredAtUtc ? [{ label: 'Retired', value: utcStamp(h.retiredAtUtc) }] : []),
      { label: 'Updated', value: utcStamp(h.updatedAtUtc) },
    ];
  });

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  /** An R multiple with its unit and a true minus. */
  r(v: number | null | undefined): string {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return `${v < 0 ? '−' : ''}${num(Math.abs(v), 2)} R`;
  }

  handoffState(s: string): RkState {
    return riState('handoff', s);
  }

  verdictState(v: string): RkState {
    return riState('accountability', v);
  }

  actionState(a: string): RkState {
    return riState('accountabilityAction', a);
  }

  constructor() {
    effect(() => {
      const id = this.strategyId();
      const show = this.show();
      untracked(() => {
        if (show && id) this.find(id);
      });
    });
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  private find(strategyId: number): void {
    this.sub?.unsubscribe();
    this.lookup.set({ status: 'loading' });
    this.sub = this.api.handoffOfStrategy(strategyId).subscribe({
      next: (r) => {
        if (r.status && r.data) return this.lookup.set({ status: 'found', handoff: r.data });
        if (r.responseCode === '-14')
          // I3 F-4: research did not create it, or the handoff that did is hidden from you — the engine answers the same.
          return this.lookup.set({ status: 'none', message: NO_PROVENANCE });
        this.lookup.set({
          status: 'error',
          message: r.message ?? 'The handoff could not be read.',
        });
      },
      error: (e: unknown) => {
        const s = failureState(e, 'The handoff could not be read.');
        this.lookup.set(
          s.status === 'notFound'
            ? { status: 'none', message: NO_PROVENANCE }
            : { status: 'error', message: s.message ?? 'The handoff could not be read.' },
        );
      },
    });
  }
}
