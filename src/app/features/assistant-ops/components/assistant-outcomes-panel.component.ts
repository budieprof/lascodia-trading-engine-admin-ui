import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { createPolledResource } from '@core/polling/polled-resource';
import { CardSkeletonComponent } from '@shared/components/feedback/card-skeleton.component';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { FeatureStateComponent } from '@shared/components/feedback/feature-state.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import { AssistantOpsApiService } from '../assistant-ops-api.service';
import {
  OUTCOME_KINDS,
  expectancyTone,
  formatPct,
  formatR,
  groupLabel,
  kindHint,
  kindLabel,
  resultLabel,
  resultTone,
  visibleGroups,
} from '../assistant-outcomes.logic';
import type { AssistantOutcomeGroup } from '../assistant-ops.types';

const DAYS = [30, 90, 180, 365] as const;

/**
 * Outcomes: what became of what the assistant recommended — the watches it created (did they fire?), the trade cards it
 * wrote (did a trade follow, and what did it realise?), and its stand-aside calls (did the plan it walked away from then
 * win or lose?). Hit rate and expectancy (average R) per kind, model, route and lesson (`GET assistant/outcomes`).
 */
@Component({
  selector: 'app-assistant-outcomes-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SelectValueDirective,
    DatePipe,
    DecimalPipe,
    RouterLink,
    CardSkeletonComponent,
    ErrorStateComponent,
    FeatureStateComponent,
    RefreshButtonComponent,
  ],
  template: `
    <div class="panel">
      <div class="toolbar">
        <label class="field">
          <span>Period</span>
          <select [appSelectValue]="days()" (change)="setDays(+$any($event.target).value)">
            @for (d of dayOptions; track d) {
              <option [value]="d">Last {{ d }} days</option>
            }
          </select>
        </label>
        <label class="field">
          <span>Kind</span>
          <select [appSelectValue]="kind()" (change)="setKind($any($event.target).value)">
            <option value="">Everything</option>
            @for (k of kinds; track k.value) {
              <option [value]="k.value">{{ k.label }}</option>
            }
          </select>
        </label>
        <span class="spacer"></span>
        <app-refresh-button [refreshing]="q.refreshing()" (refresh)="q.refresh()" />
      </div>
      <p class="intro muted">
        Whether the assistant was <strong>right</strong>, not just well-checked. A trade it led to
        is a hit when it made money; a stand-aside call is a hit when the plan it walked away from
        then reached its stop (or never filled). <strong>Expectancy</strong> is the average result
        in R — one R is the planned risk to the stop.
      </p>

      @if (q.loading()) {
        <app-card-skeleton [lines]="6" />
      } @else if (q.error() && !q.value()) {
        <app-error-state
          title="Could not load outcomes"
          message="The engine did not answer GET assistant/outcomes. An engine older than the round-4 quality build does not have it."
          (retry)="q.refresh()"
        />
      } @else if (q.value(); as v) {
        @if (v.all.total === 0) {
          <app-feature-state
            kind="waiting"
            title="Nothing to score yet in this period"
            summary="Outcomes appear as the assistant's watches fire or expire and its trade cards file or lapse."
            detail="The outcome worker checks every 15 minutes while Llm:AssistantOutcomesEnabled is on."
          />
        } @else {
          <section class="tiles" aria-label="Overall">
            <div class="tile">
              <span class="lbl">Tracked</span>
              <span class="val">{{ v.all.total }}</span>
              <span class="sub">{{ v.all.pending }} still open</span>
            </div>
            <div
              class="tile"
              [attr.data-tone]="v.all.hitRate !== null && v.all.hitRate >= 0.5 ? 'good' : 'muted'"
            >
              <span class="lbl">Hit rate</span>
              <span class="val">{{ pct(v.all.hitRate) }}</span>
              <span class="sub">{{ v.all.hits }} of {{ v.all.scored }} scored</span>
            </div>
            <div class="tile" [attr.data-tone]="eTone(v.all)">
              <span class="lbl">Expectancy</span>
              <span class="val">{{ r(v.all.expectancyR) }}</span>
              <span class="sub">sum {{ r(v.all.sumR) }}</span>
            </div>
            <div class="tile">
              <span class="lbl">Trades</span>
              <span class="val">{{ v.all.trades }}</span>
              <span class="sub"
                >{{ v.all.wins }} won · {{ v.all.losses }} lost · P&amp;L
                {{ v.all.realisedPnl | number: '1.0-2' }}</span
              >
            </div>
            <div class="tile">
              <span class="lbl">Watches fired</span>
              <span class="val">{{ pct(v.all.fireRate) }}</span>
              <span class="sub"
                >{{ v.all.fired }} fired · {{ v.all.expired }} expired ·
                {{ v.all.invalidated }} invalidated</span
              >
            </div>
          </section>

          @for (t of tables(v); track t.title) {
            @if (t.rows.length > 0) {
              <section class="card">
                <header class="card-head">
                  <h3>{{ t.title }}</h3>
                  <span class="sub">{{ t.sub }}</span>
                </header>
                <table class="grid">
                  <thead>
                    <tr>
                      <th scope="col"></th>
                      <th scope="col" class="num">Tracked</th>
                      <th scope="col" class="num">Open</th>
                      <th scope="col" class="num">Scored</th>
                      <th scope="col" class="num">Hit rate</th>
                      <th scope="col" class="num">Expectancy</th>
                      <th scope="col" class="num">Trades (W/L)</th>
                      <th scope="col" class="num">Fired</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (g of t.rows; track g.key) {
                      <tr>
                        <th scope="row" [title]="t.hint(g.key)">{{ t.label(g.key) }}</th>
                        <td class="num">{{ g.total }}</td>
                        <td class="num">{{ g.pending }}</td>
                        <td class="num">{{ g.scored }}</td>
                        <td class="num">{{ pct(g.hitRate) }}</td>
                        <td class="num" [attr.data-tone]="eTone(g)">{{ r(g.expectancyR) }}</td>
                        <td class="num">{{ g.trades }} ({{ g.wins }}/{{ g.losses }})</td>
                        <td class="num">{{ g.fired }}/{{ g.fired + g.expired + g.invalidated }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </section>
            }
          }

          <section class="card">
            <header class="card-head">
              <h3>Latest outcomes</h3>
              <span class="sub">Newest first · where each one came from</span>
            </header>
            @if (v.recent.length === 0) {
              <p class="pad muted">None.</p>
            } @else {
              <ul class="rows">
                @for (o of v.recent; track o.id) {
                  <li>
                    <div class="row-head">
                      <span class="pill" [attr.data-tone]="tone(o)">{{ result(o) }}</span>
                      <span>{{ kindName(o.kind) }} #{{ o.sourceId }}</span>
                      @if (o.symbol) {
                        <span class="muted">{{ o.symbol }} {{ o.direction ?? '' }}</span>
                      }
                      @if (o.scoreR !== null) {
                        <span class="mono">{{ r(o.scoreR) }}</span>
                      }
                      @if (o.headless) {
                        <span class="tag" title="An engine-run Patient Trader session"
                          >Patient Trader</span
                        >
                      }
                      @if (o.lessonActive) {
                        <span
                          class="tag"
                          title="An approved lesson was given to the assistant for this question"
                          >lesson</span
                        >
                      }
                      <span class="spacer"></span>
                      <span class="muted small"
                        >{{ o.artifactAtUtc | date: 'MMM d HH:mm' : 'UTC' }} UTC</span
                      >
                    </div>
                    @if (o.note) {
                      <p class="note">{{ o.note }}</p>
                    }
                    <div class="links">
                      @if (o.conversationId) {
                        <a
                          routerLink="/conversations"
                          [queryParams]="{ conversation: o.conversationId }"
                          >conversation #{{ o.conversationId }}</a
                        >
                      }
                      @if (o.tradeSignalId) {
                        ·
                        <a [routerLink]="['/trade-signals', o.tradeSignalId]"
                          >signal #{{ o.tradeSignalId }}</a
                        >
                      }
                      @if (o.model) {
                        <span class="muted">
                          · {{ o.model }}{{ o.route ? ' · ' + label(o.route) : '' }}</span
                        >
                      }
                    </div>
                  </li>
                }
              </ul>
            }
          </section>

          <details class="defs">
            <summary>How these figures are defined</summary>
            <ul>
              @for (n of v.notes; track $index) {
                <li>{{ n }}</li>
              }
            </ul>
          </details>
        }
      }
    </div>
  `,
  styles: [
    `
      .panel {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-3);
      }
      .spacer {
        flex: 1;
      }
      .field {
        display: inline-flex;
        gap: 6px;
        align-items: center;
        font-size: var(--text-sm);
        color: var(--text-secondary);
      }
      select {
        font: inherit;
        padding: 3px 6px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
      }
      .intro {
        margin: 0;
        font-size: var(--text-sm);
      }
      .tiles {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: var(--space-2);
      }
      @media (max-width: 900px) {
        .tiles {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .tile {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--space-3);
        border: 1px solid var(--border);
        border-left-width: 3px;
        border-radius: var(--radius-md);
        background: var(--bg-secondary);
      }
      .tile[data-tone='good'] {
        border-left-color: var(--profit);
      }
      .tile[data-tone='bad'] {
        border-left-color: var(--loss);
      }
      .lbl,
      .sub {
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .val {
        font-size: var(--text-xl);
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
      }
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        overflow-x: auto;
      }
      .card-head {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1) var(--space-3);
        align-items: baseline;
        padding: var(--space-3) var(--space-4);
      }
      h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .grid {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .grid th,
      .grid td {
        padding: 6px var(--space-4);
        border-top: 1px solid var(--border);
        text-align: left;
        white-space: nowrap;
      }
      .grid thead th {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-weight: normal;
      }
      .num {
        text-align: right !important;
        font-variant-numeric: tabular-nums;
      }
      td[data-tone='good'] {
        color: var(--profit);
      }
      td[data-tone='bad'] {
        color: var(--loss);
      }
      .pad {
        padding: 0 var(--space-4) var(--space-3);
        margin: 0;
      }
      .rows {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .rows > li {
        border-top: 1px solid var(--border);
        padding: var(--space-2) var(--space-4);
        font-size: var(--text-sm);
      }
      .row-head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .pill {
        font-size: var(--text-xs);
        padding: 0 8px;
        border-radius: 8px;
        border: 1px solid var(--border);
      }
      .pill[data-tone='good'] {
        color: var(--profit);
        border-color: color-mix(in srgb, var(--profit) 50%, transparent);
      }
      .pill[data-tone='bad'] {
        color: var(--loss);
        border-color: color-mix(in srgb, var(--loss) 50%, transparent);
      }
      .tag {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        border: 1px dashed var(--border);
        border-radius: 8px;
        padding: 0 6px;
      }
      .mono {
        font-variant-numeric: tabular-nums;
      }
      .note {
        margin: 4px 0 0;
        color: var(--text-secondary);
      }
      .links {
        font-size: var(--text-xs);
        margin-top: 2px;
      }
      .links a {
        color: var(--accent);
      }
      .defs {
        font-size: var(--text-sm);
        color: var(--text-secondary);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: var(--text-xs);
      }
    `,
  ],
})
export class AssistantOutcomesPanelComponent {
  private readonly api = inject(AssistantOpsApiService);

  protected readonly dayOptions = DAYS;
  protected readonly kinds = OUTCOME_KINDS;
  readonly days = signal(90);
  readonly kind = signal('');

  readonly q = createPolledResource(() => this.api.outcomes(this.days(), this.kind() || null), {
    intervalMs: 300_000,
  });

  setDays(d: number): void {
    if (d === this.days()) return;
    this.days.set(d);
    this.q.refresh();
  }

  setKind(k: string): void {
    if (k === this.kind()) return;
    this.kind.set(k);
    this.q.refresh();
  }

  protected tables(v: {
    byKind: AssistantOutcomeGroup[];
    byModel: AssistantOutcomeGroup[];
    byRoute: AssistantOutcomeGroup[];
    bySession: AssistantOutcomeGroup[];
    byLessonActive: AssistantOutcomeGroup[];
    byLesson: AssistantOutcomeGroup[];
  }) {
    const plain = (k: string) => groupLabel(k);
    const none = () => '';
    return [
      {
        title: 'By kind',
        sub: 'What it recommended',
        rows: visibleGroups(v.byKind),
        label: kindLabel,
        hint: kindHint,
      },
      {
        title: 'By model',
        sub: 'The model that wrote it',
        rows: visibleGroups(v.byModel),
        label: plain,
        hint: none,
      },
      {
        title: 'By route',
        sub: 'Main model, or a simple question routed to the cheaper model',
        rows: visibleGroups(v.byRoute),
        label: plain,
        hint: none,
      },
      {
        title: 'Operator vs Patient Trader',
        sub: 'Who asked',
        rows: visibleGroups(v.bySession),
        label: plain,
        hint: none,
      },
      {
        title: 'With a lesson vs without',
        sub: 'Was an approved lesson given to the assistant for that question',
        rows: visibleGroups(v.byLessonActive),
        label: plain,
        hint: none,
      },
      {
        title: 'Per lesson',
        sub: 'Questions each approved lesson was given to',
        rows: visibleGroups(v.byLesson),
        label: (k: string) => `Lesson #${k}`,
        hint: none,
      },
    ];
  }

  protected pct = formatPct;
  protected r = formatR;
  protected eTone = expectancyTone;
  protected label = groupLabel;
  protected kindName = kindLabel;
  protected result = resultLabel;
  protected tone = resultTone;
}
