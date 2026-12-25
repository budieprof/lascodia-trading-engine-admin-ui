import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe, PercentPipe } from '@angular/common';

import type { AnalysisMonitorBoardCounters } from '@features/analysis-monitors/analysis-monitors.types';
import { formatAge } from '@features/analysis-monitors/monitor-format';
import { unhealthyBanner } from '@features/analysis-monitors/watch-health';

/**
 * The monitor worker's health ribbon on the monitors board: is the `llm` worker evaluating, how fresh and how stale
 * its checks are, the Pine share of watches per author, and the banner for Pine watches whose script cannot be read.
 * Split out of `analysis-monitors-page` (U31, 2026-12-25) so the page stays under the 16 kB component-style line.
 * The host is a flex column with the page's own gap, so the ribbon and its banner keep the spacing they had as
 * direct children of `.page`.
 */
@Component({
  selector: 'app-monitor-worker-ribbon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, PercentPipe],
  template: `
    @let c = counters();
    <div class="ribbon" [attr.data-health]="health()">
      <span class="pulse" [attr.data-health]="health()"></span>
      @switch (health()) {
        @case ('stalled') {
          <span
            ><b>The monitor worker is not evaluating.</b> {{ c.active }} monitor{{
              c.active === 1 ? '' : 's'
            }}
            read as Active, but {{ freshestCheck() }}. Nothing will fire until the
            <code>llm</code> role process is running with
            <code>Llm:SpotMonitorEnabled</code> on.</span
          >
        }
        @case ('behind') {
          <span
            ><b>Worker behind.</b> {{ c.workerOverdueCount }} of {{ c.active }} armed monitor{{
              c.active === 1 ? '' : 's'
            }}
            {{ c.workerOverdueCount === 1 ? 'is' : 'are' }} overdue for a check — starved or stuck
            on a subset.</span
          >
        }
        @case ('idle') {
          <span><b>Worker idle</b> — nothing is armed.</span>
        }
        @default {
          <span><b>Worker healthy</b></span>
        }
      }
      @if (has(c.workerLastCheckSeconds)) {
        <span class="rib-fact"
          >freshest check <b>{{ age(c.workerLastCheckSeconds) }}</b> ago</span
        >
      }
      @if (has(c.workerStalestCheckSeconds)) {
        <span class="rib-fact"
          >stalest <b>{{ age(c.workerStalestCheckSeconds) }}</b></span
        >
      }
      @if (c.activeHunter > 0) {
        <span class="rib-fact"
          ><b>{{ c.activeHunter }}</b> hunter-armed</span
        >
      }
      @for (k of c.watchKindsByOrigin ?? []; track k.origin) {
        <span
          class="rib-fact"
          [title]="
            k.scriptAi +
            ' AI-written, ' +
            k.scriptSynthesized +
            ' engine-synthesised, ' +
            k.plain +
            ' plain — last 30 days'
          "
          >{{ k.origin }}: <b>{{ k.scriptShare | percent: '1.0-0' }}</b> Pine of {{ k.total }}</span
        >
      }
      <span class="rib-stamp">live · {{ asOfUtc() | date: 'HH:mm:ss' : 'UTC' }} UTC</span>
    </div>
    <!-- A Pine watch whose script cannot be read never fires, and nothing else says so. -->
    @if (unhealthyText(); as t) {
      <div class="ribbon warn">{{ t }}</div>
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .ribbon {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px var(--space-4);
        padding: 8px var(--space-4);
        border-radius: var(--radius-md);
        border: 1px solid var(--border);
        background: var(--bg-secondary);
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .ribbon b {
        color: var(--text-primary);
      }
      .ribbon[data-health='stalled'] {
        background: color-mix(in srgb, var(--tone-red) 10%, var(--bg-secondary));
        border-color: color-mix(in srgb, var(--tone-red) 35%, transparent);
        color: var(--tone-red);
      }
      .ribbon[data-health='stalled'] b {
        color: var(--tone-red);
      }
      .ribbon[data-health='behind'],
      .ribbon.warn {
        background: color-mix(in srgb, var(--tone-amber) 10%, var(--bg-secondary));
        border-color: color-mix(in srgb, var(--tone-amber) 35%, transparent);
      }
      .ribbon code {
        font-family: var(--font-mono, monospace);
      }
      .pulse {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--profit);
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--profit) 60%, transparent);
        animation: pulse 2s infinite;
        flex: none;
      }
      .pulse[data-health='behind'] {
        background: var(--warning);
        animation: none;
      }
      .pulse[data-health='stalled'] {
        background: var(--loss);
        animation: none;
      }
      .pulse[data-health='idle'] {
        background: var(--text-tertiary);
        animation: none;
      }
      @keyframes pulse {
        70% {
          box-shadow: 0 0 0 7px transparent;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .pulse {
          animation: none;
        }
      }
      .rib-fact {
        white-space: nowrap;
      }
      .rib-stamp {
        margin-left: auto;
        color: var(--text-tertiary);
        white-space: nowrap;
      }
    `,
  ],
})
export class MonitorWorkerRibbonComponent {
  readonly counters = input.required<AnalysisMonitorBoardCounters>();
  readonly asOfUtc = input<string | null | undefined>(null);

  protected readonly unhealthyText = computed(() => unhealthyBanner(this.counters()));

  protected readonly health = computed<'ok' | 'behind' | 'stalled' | 'idle'>(() => {
    const c = this.counters();
    if (c.workerLooksStalled) return 'stalled';
    if (c.workerOverdueCount > 0) return 'behind';
    if (c.active === 0) return 'idle';
    return 'ok';
  });

  // These compare with `=== null || === undefined` because the template lint rule forbids loose
  // equality, and `=== null` alone would render a never-checked monitor as "0s ago".
  protected readonly freshestCheck = computed(() => {
    const f = this.counters().workerLastCheckSeconds;
    return f === null || f === undefined
      ? 'none of them has ever been checked'
      : `the freshest check is ${formatAge(f)} old`;
  });

  /** Template null-check: the lint rule forbids `!= null` in templates, and `!== null` alone misses undefined. */
  protected has<T>(v: T): v is NonNullable<T> {
    return v !== null && v !== undefined;
  }

  protected age(s: number): string {
    return formatAge(s);
  }
}
