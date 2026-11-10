import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { catchError, map, of } from 'rxjs';

import { AnalysisMonitorsService } from '@core/services/analysis-monitors.service';
import type {
  WatchAuthorStats,
  WatchAuthorStatsRow,
} from '@features/analysis-monitors/analysis-monitors.types';
import { authorWord, fireRateText, originWord } from '@features/analysis-monitors/watch-health';

/**
 * Fire rate per watch author (`GET analysis-monitors/fire-rates`): of the watches each origin created in the last 30 /
 * 90 days, how many fired, expired, were pruned by the weekly prune, were invalidated or cancelled, and are still live.
 * Collapsed by default and loaded only when opened — it is a review, not a live counter.
 */
@Component({
  selector: 'app-watch-author-stats',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    <details class="author-stats" (toggle)="onToggle($event)">
      <summary>
        Watch fire rate by author
        <span class="muted small">· created / fired / expired / pruned</span>
      </summary>
      @if (loading()) {
        <p class="muted small">Loading…</p>
      } @else if (failed()) {
        <p class="muted small">
          The engine did not answer.
          <button type="button" class="link-btn" (click)="load()">Retry</button>
        </p>
      } @else if (stats(); as s) {
        <div class="windows">
          @for (w of s.windows; track w.days) {
            <div class="window">
              <div class="window-head">
                <strong>Last {{ w.days }} days</strong>
                <span class="muted small">since {{ w.sinceUtc | date: 'MMM d' : 'UTC' }}</span>
              </div>
              @if (w.byOrigin.length === 0) {
                <p class="muted small">No watches created.</p>
              } @else {
                <table class="stats">
                  <thead>
                    <tr>
                      <th>Author</th>
                      <th class="num">Created</th>
                      <th class="num">Fired</th>
                      <th class="num">Fire rate</th>
                      <th class="num">Expired</th>
                      <th class="num">Pruned</th>
                      <th class="num">Invalidated</th>
                      <th class="num">Cancelled</th>
                      <th class="num">Live</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of w.byOrigin; track r.origin) {
                      <tr class="origin">
                        <td>{{ origin(r.origin) }}</td>
                        <td class="num">{{ r.created }}</td>
                        <td class="num">{{ r.fired }}</td>
                        <td class="num">{{ rate(r) }}</td>
                        <td class="num">{{ r.expired }}</td>
                        <td class="num">{{ r.pruned }}</td>
                        <td class="num">{{ r.invalidated }}</td>
                        <td class="num">{{ r.cancelled }}</td>
                        <td class="num">{{ r.live }}</td>
                      </tr>
                      @for (a of authorsOf(w.rows, r.origin); track a.scriptAuthor) {
                        <tr class="author">
                          <td>— {{ author(a.scriptAuthor) }}</td>
                          <td class="num">{{ a.created }}</td>
                          <td class="num">{{ a.fired }}</td>
                          <td class="num">{{ rate(a) }}</td>
                          <td class="num">{{ a.expired }}</td>
                          <td class="num">{{ a.pruned }}</td>
                          <td class="num">{{ a.invalidated }}</td>
                          <td class="num">{{ a.cancelled }}</td>
                          <td class="num">{{ a.live }}</td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              }
            </div>
          }
        </div>
      }
    </details>
  `,
  styles: [
    `
      .author-stats {
        margin: 0.5rem 0 1rem;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 0.5rem 0.75rem;
        background: var(--surface);
      }
      summary {
        cursor: pointer;
        font-weight: 600;
      }
      .windows {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
        gap: 1rem;
        margin-top: 0.5rem;
      }
      .window-head {
        display: flex;
        gap: 0.5rem;
        align-items: baseline;
        margin-bottom: 0.25rem;
      }
      table.stats {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      th,
      td {
        padding: 0.2rem 0.4rem;
        text-align: left;
      }
      th.num,
      td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      tr.origin td {
        border-top: 1px solid var(--border);
        font-weight: 600;
      }
      tr.author td {
        color: var(--text-muted);
      }
      .link-btn {
        background: none;
        border: none;
        color: var(--accent);
        cursor: pointer;
        padding: 0;
      }
    `,
  ],
})
export class WatchAuthorStatsComponent {
  private readonly svc = inject(AnalysisMonitorsService);

  protected readonly stats = signal<WatchAuthorStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  private readonly loaded = computed(() => this.stats() !== null);

  protected onToggle(event: Event): void {
    if ((event.target as HTMLDetailsElement).open && !this.loaded() && !this.loading()) this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.svc
      .getAuthorStats([30, 90])
      .pipe(
        map((r) => (r?.status && r.data ? r.data : null)),
        catchError(() => of(null)),
      )
      .subscribe((s) => {
        this.loading.set(false);
        this.failed.set(s === null);
        this.stats.set(s);
      });
  }

  protected authorsOf(rows: WatchAuthorStatsRow[], origin: string): WatchAuthorStatsRow[] {
    const list = rows.filter((r) => r.origin === origin);
    return list.length > 1 ? list : [];
  }

  protected rate(r: WatchAuthorStatsRow): string {
    return fireRateText(r);
  }

  protected origin(o: string): string {
    return originWord(o);
  }

  protected author(a: string): string {
    return authorWord(a);
  }
}
