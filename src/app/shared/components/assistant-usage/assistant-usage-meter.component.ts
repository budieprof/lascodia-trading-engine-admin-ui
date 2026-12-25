import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, filter } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { RealtimeService } from '@core/realtime/realtime.service';

import {
  headlineWindow,
  percent,
  resetText,
  tierLabel,
  usageTone,
  windowText,
  type AssistantUsage,
  type AssistantUsageWindow,
} from './assistant-usage';

/**
 * The organisation's assistant allowance (`GET assistant/usage`). `compact`: one line with a bar
 * for the assistant chat panel — the fullest (or reached) window, a warning tint at 80%, the limit
 * message when reached. `full`: both windows with tokens and calls, for assistant Health.
 * Refreshes every minute and when a question finishes. An engine without the endpoint shows nothing.
 */
@Component({
  selector: 'app-assistant-usage-meter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (usage(); as u) {
      @if (variant() === 'compact') {
        <div
          class="meter compact"
          [class.warn]="tone() === 'warn'"
          [class.limit]="tone() === 'limit'"
          role="status"
          [attr.aria-label]="'AI allowance ' + headlinePct() + '% used'"
          [title]="title()"
        >
          <span class="label"
            >{{ u.scope === 'global' ? 'Engine AI' : 'AI' }}
            {{ headline()?.window === 'month' ? 'this month' : 'today' }}</span
          >
          <span class="bar" aria-hidden="true"
            ><span class="fill" [style.width.%]="headlinePct()"></span
          ></span>
          <span class="pct">{{ headlinePct() }}%</span>
          <span class="reset">· {{ resetOf(headline()) }}</span>
        </div>
        @if (u.reached || u.warning) {
          <p class="note" [class.limit]="u.reached">{{ u.message }}</p>
        }
      } @else {
        <section
          class="meter full"
          [class.warn]="tone() === 'warn'"
          [class.limit]="tone() === 'limit'"
        >
          <header>
            <h3>AI allowance</h3>
            <span class="sub">
              {{ tierOf(u.tier) }}
              @if (u.planName) {
                · {{ u.planName }} plan
              }
              @if (u.overridden) {
                · set by the platform for this organisation
              }
            </span>
          </header>
          @for (w of windows(); track w.window) {
            <div class="row">
              <span class="win">{{ w.window === 'month' ? 'This month' : 'Today' }}</span>
              <span class="bar" aria-hidden="true"
                ><span class="fill" [style.width.%]="pct(w.usedFraction)"></span
              ></span>
              <span class="pct">{{ pct(w.usedFraction) }}%</span>
              <span class="detail">{{ textOf(w) }} · {{ resetOf(w) }}</span>
            </div>
          }
          @if (u.message) {
            <p class="note" [class.limit]="u.reached">{{ u.message }}</p>
          } @else if (!u.limited) {
            <p class="note muted">No limit applies.</p>
          }
        </section>
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .meter {
        --tone: var(--accent, #0071e3);
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .meter.warn {
        --tone: #ff9500;
      }
      .meter.limit {
        --tone: #ff3b30;
      }
      .compact {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        font-variant-numeric: tabular-nums;
      }
      .bar {
        position: relative;
        flex: 0 0 72px;
        height: 5px;
        border-radius: 3px;
        background: var(--bg-tertiary);
        overflow: hidden;
      }
      .full .bar {
        flex: 1 1 160px;
        max-width: 280px;
      }
      .fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: var(--tone);
        border-radius: 3px;
      }
      .pct {
        color: var(--text-primary);
        min-width: 3ch;
      }
      .reset,
      .detail {
        color: var(--text-tertiary);
      }
      .note {
        margin: 2px 10px 6px;
        font-size: var(--text-xs);
        color: var(--tone);
      }
      .note.muted {
        color: var(--text-tertiary);
      }
      .full {
        padding: var(--space-4, 16px);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg, 12px);
        background: var(--bg-secondary);
      }
      .full header {
        display: flex;
        align-items: baseline;
        gap: 8px;
        margin-bottom: 8px;
      }
      .full h3 {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .full .sub {
        color: var(--text-tertiary);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 3px 0;
        font-variant-numeric: tabular-nums;
      }
      .win {
        min-width: 80px;
        color: var(--text-primary);
      }
      .full .note {
        margin: 8px 0 0;
      }
    `,
  ],
})
export class AssistantUsageMeterComponent {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);

  /** `compact` (chat panel) or `full` (assistant Health). */
  readonly variant = input<'compact' | 'full'>('compact');

  protected readonly usage = signal<AssistantUsage | null>(null);
  protected readonly tone = computed(() => usageTone(this.usage()));
  protected readonly headline = computed(() => {
    const u = this.usage();
    return u ? headlineWindow(u) : null;
  });
  protected readonly headlinePct = computed(() => percent(this.headline()?.usedFraction));
  protected readonly windows = computed(() => {
    const u = this.usage();
    return u ? [u.daily, u.monthly].filter((w): w is AssistantUsageWindow => !!w) : [];
  });
  protected readonly title = computed(() => {
    const u = this.usage();
    if (!u) return '';
    return [
      tierLabel(u.tier),
      ...this.windows().map((w) => `${w.window === 'month' ? 'Month' : 'Today'}: ${windowText(w)}`),
    ].join('\n');
  });

  protected readonly pct = percent;
  protected readonly tierOf = tierLabel;
  protected readonly textOf = windowText;
  protected readonly resetOf = resetText;

  constructor() {
    this.load();
    this.realtime.connect();
    this.realtime
      .on<{ phase?: string }>('assistantProgress')
      .pipe(
        filter((ev) => ev?.phase === 'done'),
        debounceTime(1500),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.load());
    const timer = setInterval(() => this.load(), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private load(): void {
    this.api.get<ResponseData<AssistantUsage>>('/assistant/usage', { silent: true }).subscribe({
      next: (res) =>
        this.usage.set(res?.status && res.data && typeof res.data === 'object' ? res.data : null),
      // An engine without the endpoint (or a caller without access) simply has no meter.
      error: () => this.usage.set(null),
    });
  }
}
