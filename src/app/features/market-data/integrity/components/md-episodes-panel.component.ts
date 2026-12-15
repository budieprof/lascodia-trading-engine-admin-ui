import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { createPolledResource } from '@core/polling/polled-resource';
import { refetchOnChange } from '@core/polling/refetch-on-change';
import { errorText } from '@features/iam/iam.logic';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { MarketDataIntegrityApiService } from '../md-integrity-api.service';
import {
  SYMBOL_PATTERN,
  durationText,
  normSymbol,
  pipsText,
  utcInputToIso,
  utcText,
} from '../md-integrity.logic';
import type { FallbackEpisodeFilter } from '../md-integrity.types';

const PAGE_SIZE = 25;

/**
 * The fallback episode ledger (engine `POST admin/md/live-price-fallback/episodes/list`, newest first): per episode
 * the symbol, when it started and ended, the sources that served it, why it entered and left, the divergence it saw
 * against its bound, source switches, refusals, quote updates, and the reconciliation's history check of it.
 * Filters: symbol, an overlapping UTC window, open only. Refreshed by `liveFallbackChanged`.
 */
@Component({
  selector: 'app-md-episodes-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RefreshButtonComponent],
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    <section class="card" aria-labelledby="mdi-ep-title" data-testid="mdi-episodes">
      <header class="card-head">
        <h3 id="mdi-ep-title">Fallback episodes</h3>
        @if (list.value(); as v) {
          <span class="count">{{ v.pager.totalItemCount }}</span>
        }
        <span class="hint"
          >each stretch a symbol's live consumers read a secondary, newest first</span
        >
        <span class="spacer"></span>
        <app-refresh-button [refreshing]="list.refreshing()" (refresh)="list.refresh()" />
      </header>
      <div class="toolbar" role="group" aria-label="Filter episodes">
        <label class="field">
          <span class="label">Symbol</span>
          <input
            class="input-sm"
            [ngModel]="symbol()"
            (ngModelChange)="symbol.set($event); page.set(1)"
            maxlength="10"
            placeholder="all"
            autocomplete="off"
            [attr.aria-invalid]="!!symbolProblem()"
          />
        </label>
        <label class="field">
          <span class="label">From (UTC)</span>
          <input
            class="input-sm"
            type="datetime-local"
            [ngModel]="from()"
            (ngModelChange)="from.set($event); page.set(1)"
          />
        </label>
        <label class="field">
          <span class="label">To (UTC)</span>
          <input
            class="input-sm"
            type="datetime-local"
            [ngModel]="to()"
            (ngModelChange)="to.set($event); page.set(1)"
          />
        </label>
        <label class="toggle" [class.on]="openOnly()">
          <input
            type="checkbox"
            [ngModel]="openOnly()"
            (ngModelChange)="openOnly.set($event); page.set(1)"
          />
          Open only
        </label>
        @if (symbolProblem()) {
          <span class="small muted" role="status">{{ symbolProblem() }}</span>
        }
      </div>

      @if (list.error() && !list.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(list.error()) }}
        </p>
      } @else if (list.loading()) {
        <p class="pad muted">Loading…</p>
      } @else if (rows().length === 0) {
        <div class="empty">
          <strong>No episode matches.</strong>
          An episode starts when a symbol's designated source stops delivering live ticks and a
          secondary passes every guard.
        </div>
      } @else {
        <div class="table-wrap">
          <table class="grid" data-testid="mdi-episode-rows">
            <caption class="sr-only">
              Fallback episodes
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Started</th>
                <th scope="col">Ended</th>
                <th scope="col" class="num">Duration</th>
                <th scope="col">Served by</th>
                <th scope="col">Why</th>
                <th scope="col" class="num" title="Largest and last divergence against the bound">
                  Divergence max / last / bound
                </th>
                <th scope="col" class="num">Switches</th>
                <th scope="col" class="num">Refusals</th>
                <th scope="col" class="num">Quotes</th>
                <th
                  scope="col"
                  title="The reconciliation's check that no other source wrote history during it"
                >
                  History check
                </th>
              </tr>
            </thead>
            <tbody>
              @for (e of rows(); track e.id) {
                <tr>
                  <td>
                    <span class="ident">{{ e.symbol }}</span>
                    <span class="sub">#{{ e.id }}</span>
                  </td>
                  <td class="small nowrap">{{ utc(e.startedAtUtc) }}</td>
                  <td class="small nowrap">
                    @if (e.open) {
                      <span class="chip warn">open</span>
                      <span class="sub">active {{ utc(e.lastActiveUtc) }}</span>
                    } @else {
                      {{ utc(e.endedAtUtc) }}
                    }
                  </td>
                  <td class="num">{{ dur(e.durationSeconds) }}</td>
                  <td class="small">
                    <span class="mono">{{ e.sourceId ?? '—' }}</span>
                    @if (e.sourcesUsed && e.sourcesUsed !== e.sourceId) {
                      <span class="sub">used: {{ e.sourcesUsed }}</span>
                    }
                    <span class="sub"
                      >designated {{ e.primarySourceId ?? e.designatedInstanceId ?? '—' }}</span
                    >
                  </td>
                  <td class="small">
                    {{ e.entryReason }}
                    @if (e.exitReason) {
                      <span class="sub">left: {{ e.exitReason }}</span>
                    }
                  </td>
                  <td class="num">
                    {{ pips(e.maxDivergencePips) }} / {{ pips(e.lastDivergencePips) }} /
                    {{ pips(e.divergenceBoundPips) }}
                  </td>
                  <td class="num">{{ e.sourceSwitches }}</td>
                  <td class="num">{{ e.refusals }}</td>
                  <td class="num">{{ e.quoteUpdates }}</td>
                  <td class="small">
                    @if (e.historyCheckedAtUtc) {
                      @if (e.historyViolations) {
                        <span class="chip bad">{{ e.historyViolations }} violation(s)</span>
                      } @else {
                        <span class="chip ok">clean</span>
                      }
                      <span class="sub">{{ utc(e.historyCheckedAtUtc) }}</span>
                    } @else {
                      <span class="muted">not checked yet</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <nav class="pager" aria-label="Episode pages">
          <span>Page {{ page() }} of {{ pages() }}</span>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            [disabled]="page() <= 1"
            (click)="page.set(page() - 1)"
          >
            Previous
          </button>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            [disabled]="page() >= pages()"
            (click)="page.set(page() + 1)"
          >
            Next
          </button>
        </nav>
      }
    </section>
  `,
})
export class MdEpisodesPanelComponent {
  private readonly api = inject(MarketDataIntegrityApiService);

  readonly symbol = signal('');
  readonly from = signal('');
  readonly to = signal('');
  readonly openOnly = signal(false);
  readonly page = signal(1);

  readonly symbolProblem = computed(() => {
    const s = normSymbol(this.symbol());
    return s && !SYMBOL_PATTERN.test(s) ? 'Symbol: 1-10 letters or digits.' : null;
  });

  /** The filter as sent (nested `filter`; a malformed symbol is left out rather than sent). */
  readonly filter = computed<FallbackEpisodeFilter>(() => {
    const f: FallbackEpisodeFilter = {};
    const s = normSymbol(this.symbol());
    if (s && !this.symbolProblem()) f.symbol = s;
    const from = utcInputToIso(this.from());
    const to = utcInputToIso(this.to());
    if (from) f.fromUtc = from;
    if (to) f.toUtc = to;
    if (this.openOnly()) f.openOnly = true;
    return f;
  });

  readonly list = createPolledResource(
    () =>
      this.api.episodes({
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
        filter: this.filter(),
      }),
    {
      intervalMs: 60_000,
      refreshOn: ['liveFallbackChanged'],
      refreshDebounceMs: 1_500,
      key: () => [this.page(), this.filter()],
    },
  );

  readonly rows = computed(() => this.list.value()?.data ?? []);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.list.value()?.pager.totalItemCount ?? 0) / PAGE_SIZE)),
  );

  protected readonly utc = utcText;
  protected readonly dur = durationText;
  protected readonly pips = pipsText;

  constructor() {
    refetchOnChange(
      () => [this.page(), this.filter()],
      () => this.list.refresh(),
      300,
    );
  }

  errorOf(err: unknown): string {
    return errorText(err, 'The engine did not answer.');
  }
}
