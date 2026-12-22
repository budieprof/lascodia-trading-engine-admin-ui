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
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import { failureState } from '../../../model/panel-state';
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
  imports: [DatePipe, RouterLink, RiEntryComponent],
  styles: [
    `
      .kv {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 12px;
        margin: 6px 0;
        font-size: 0.8rem;
      }
      .kv dt {
        color: var(--text-secondary);
      }
      .kv dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .bad {
        color: var(--loss, #c62828);
      }
      .ok {
        color: var(--profit, #1a7f37);
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        overflow-wrap: anywhere;
      }
      .tbl-wrap {
        overflow-x: auto;
        max-width: 100%;
      }
      table {
        border-collapse: collapse;
        font-size: 0.78rem;
      }
      th,
      td {
        text-align: left;
        padding: 2px 6px;
        border-bottom: 1px solid var(--border);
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
        <h4>Research provenance</h4>
        @switch (lookup().status) {
          @case ('loading') {
            <p role="status" class="muted">Reading the research handoff…</p>
          }
          @case ('none') {
            <p role="status" data-testid="ri-provenance-none">{{ $any(lookup()).message }}</p>
          }
          @case ('error') {
            <p role="alert" data-testid="ri-provenance-error">{{ $any(lookup()).message }}</p>
          }
          @case ('found') {
            @let h = $any(lookup()).handoff;
            <dl class="kv" data-testid="ri-provenance-handoff">
              <dt>Handoff</dt>
              <dd>
                <a routerLink="/research-studio/intelligence/deployment">#{{ h.id }}</a> ·
                {{ h.status }}
                @if (h.statusReason) {
                  — {{ h.statusReason }}
                }
              </dd>
              <dt>Confirmation</dt>
              <dd>#{{ h.confirmationId }} · holdout evaluation #{{ h.holdoutEvaluationId }}</dd>
              <dt>Registration</dt>
              <dd>
                #{{ h.registrationId }} <code>{{ h.registrationDesignHash }}</code>
              </dd>
              <dt>Question / findings</dt>
              <dd>
                @if (h.questionId) {
                  <a [routerLink]="['/research-studio/intelligence/questions', h.questionId]"
                    >question #{{ h.questionId }}</a
                  >
                }
                @for (f of h.findingIds; track f) {
                  ·
                  <a [routerLink]="['/research-studio/intelligence/findings', f]"
                    >finding #{{ f }}</a
                  >
                }
              </dd>
              <dt>Created by</dt>
              <dd>
                <a [routerLink]="['/research-studio/intelligence/agents', h.agentRunId]"
                  >{{ h.agentRole }} run #{{ h.agentRunId }}</a
                >
                on {{ h.createdAtUtc | date: 'd MMM y' : 'UTC' }}
              </dd>
              @if (h.releaseId || h.bindingId) {
                <dt>Model</dt>
                <dd>
                  @if (h.releaseId) {
                    release #{{ h.releaseId }}
                  }
                  @if (h.bindingId) {
                    · binding #{{ h.bindingId }} ({{ h.bindingAlias }})
                  }
                </dd>
              }
            </dl>
            @if (accountability().length) {
              <div class="tbl-wrap">
                <table data-testid="ri-provenance-accountability">
                  <caption class="sr-only">
                    Accountability: observed results against the registered prediction
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">At</th>
                      <th scope="col">Trades (paper / live)</th>
                      <th scope="col">Observed net R / trade</th>
                      <th scope="col">Predicted interval</th>
                      <th scope="col">Verdict</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of accountability(); track a.id) {
                      <tr>
                        <th scope="row">{{ a.atUtc | date: 'd MMM y' : 'UTC' }}</th>
                        <td>{{ a.paperTrades }} / {{ a.liveTrades }}</td>
                        <td>{{ a.observedNetRPerTrade ?? '—' }}</td>
                        <td>[{{ a.predictionLow }}, {{ a.predictionHigh }}]</td>
                        <td
                          [class.bad]="a.verdict === 'Diverged' || a.verdict === 'DrawdownBreach'"
                          [class.ok]="a.verdict === 'Within'"
                        >
                          {{ a.verdict }} ({{ a.action }})
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted" role="status">No accountability record yet.</p>
            }
          }
        }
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
