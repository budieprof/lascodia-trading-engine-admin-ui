import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';

import { isRouteMissing } from '../../model/ri-logic';
import { RiDeployApiService } from '../../services/ri-deploy-api.service';
import {
  RESEARCH_GENERATION_SOURCE,
  RESEARCH_GENERATION_SOURCE_VALUE,
  type ResearchHandoff,
} from '../../types/ri-deploy.types';
import { RiEntryComponent } from '../ri-entry/ri-entry.component';
import { RiPendingComponent } from '../ri-pending/ri-pending.component';

/** The generation source a Research Intelligence handoff stamps (FR-21): `ResearchIntelligence` (= 10 on feat/ri-c). */
export const RI_GENERATION_SOURCE = RESEARCH_GENERATION_SOURCE;

export function isResearchIntelligenceSource(source: string | number | null | undefined): boolean {
  if (typeof source === 'number') return source === RESEARCH_GENERATION_SOURCE_VALUE;
  return (
    typeof source === 'string' && source.trim().toLowerCase() === RI_GENERATION_SOURCE.toLowerCase()
  );
}

/** Handoff rows scanned to find this strategy's (the engine has no handoff-by-strategy route). */
const SCAN = 200;

type Lookup =
  | { status: 'loading' }
  | { status: 'found'; handoff: ResearchHandoff }
  | { status: 'none' }
  | { status: 'pending' }
  | { status: 'error'; message: string };

/**
 * Research provenance on a strategy's creation record, for strategies the RI candidate handoff created (engine wave C,
 * `GenerationSource = ResearchIntelligence`). Nothing renders for any other strategy or for a person without
 * `intel.read`. The handoff row carries the provenance: confirmation, registration hash, holdout evaluation, question and
 * findings, status and the latest FR-23 accountability verdict; while the running engine does not serve the handoff route
 * the panel says so. The evidence backtest is also looked up in the research memory (`backtest:{id}`). Inline styles: it
 * sits on the strategy page, whose specs do not resolve `styleUrls`.
 */
@Component({
  selector: 'app-ri-strategy-provenance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, RiEntryComponent, RiPendingComponent],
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
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        overflow-wrap: anywhere;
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
          @case ('pending') {
            <app-ri-pending
              title="Provenance not served yet"
              detail="this engine does not serve research handoffs yet."
              waitsOn="feat/ri-c (wave C merge)"
            />
          }
          @case ('none') {
            <p role="status" data-testid="ri-provenance-none">
              No handoff record names this strategy among the latest {{ scan }} handoffs.
            </p>
          }
          @case ('error') {
            <p role="alert">{{ $any(lookup()).message }}</p>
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
              @if (latestVerdict(); as v) {
                <dt>Accountability</dt>
                <dd [class.bad]="v.verdict === 'Diverged' || v.verdict === 'DrawdownBreach'">
                  {{ v.verdict }} ({{ v.action }})
                </dd>
              }
            </dl>
          }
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
  readonly scan = SCAN;
  readonly show = computed(
    () =>
      isResearchIntelligenceSource(this.generationSource()) &&
      this.auth.hasPermission('intel.read'),
  );
  readonly lookup = signal<Lookup>({ status: 'loading' });
  readonly latestVerdict = computed(() => {
    const l = this.lookup();
    if (l.status !== 'found') return null;
    const a = [...(l.handoff.accountability ?? [])].sort((x, y) => y.atUtc.localeCompare(x.atUtc));
    return a[0] ?? null;
  });

  constructor() {
    effect(() => {
      const id = this.strategyId();
      const show = this.show();
      untracked(() => {
        if (show && id) this.find(id);
      });
    });
  }

  private find(strategyId: number): void {
    this.lookup.set({ status: 'loading' });
    this.api.handoffs({ itemCountPerPage: SCAN }).subscribe({
      next: (r) => {
        if (!r.status)
          return this.lookup.set({
            status: 'error',
            message: r.message ?? 'The handoffs could not be read.',
          });
        const row = (r.data?.data ?? []).find((h) => h.strategyId === strategyId);
        if (!row) return this.lookup.set({ status: 'none' });
        this.lookup.set({ status: 'found', handoff: row });
        // The list row has no accountability records; the detail does.
        this.api.handoff(row.id).subscribe({
          next: (d) => {
            if (d.status && d.data) this.lookup.set({ status: 'found', handoff: d.data });
          },
          error: () => undefined,
        });
      },
      error: (e: unknown) =>
        this.lookup.set(
          isRouteMissing(e)
            ? { status: 'pending' }
            : { status: 'error', message: 'The handoffs could not be read.' },
        ),
    });
  }
}
