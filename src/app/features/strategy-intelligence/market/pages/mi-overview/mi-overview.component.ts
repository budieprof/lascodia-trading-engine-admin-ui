import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  age,
  num,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import {
  MARKET_AREA,
  MI_ENABLED_KEY,
  consumerLabel,
  emptyWords,
  errorRateText,
  shortVersion,
} from '../../model/market-logic';
import { shareOf } from '../../model/market-charts';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import type { RegimeConsumer, RegimeVersionSummary } from '../../types/market.types';

const WINDOWS = [1, 7, 30, 90] as const;

const onOff = (on: boolean | undefined, onWord = 'On', offWord = 'Off'): RkState =>
  on === undefined
    ? { tone: 'neutral', label: 'unknown' }
    : on
      ? { tone: 'ok', label: onWord }
      : { tone: 'neutral', label: offWord };

/**
 * Overview (`/strategy-intelligence/market`): is regime capture recording, is the stream keeping up, which consumers
 * use labels, which classifier version is live. Reads `status` (the shell's store), `consumers?days` and
 * `classifier-versions`. The switches are THIS API process's (platform, capture, buffer) — workers run elsewhere.
 */
@Component({
  selector: 'app-mi-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiLimitsComponent,
    MiOffNoticeComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <div class="stack" data-testid="mi-overview">
      <div class="toolbar">
        <p class="clock" data-testid="mi-ov-clock">
          @if (consumers().status === 'loading' && !consumers().data) {
            Reading…
          } @else {
            Live: re-read on every market change · Refresh to re-read now
          }
        </p>
        <app-refresh-button [refreshing]="loading()" (refresh)="refresh()" />
      </div>

      <mi-off-notice subject="records and counts" />

      @if (store?.status(); as s) {
        <rk-kpi-strip
          [kpis]="kpis()"
          source="engine GET market-intelligence/status · the organisation's totals, all time"
          label="Market intelligence at a glance"
        />
        <ul class="goto" aria-label="Open">
          <li
            ><a [routerLink]="[area, 'records']" data-testid="mi-ov-go-records"
              >Regime history</a
            ></li
          >
          <li><a [routerLink]="[area, 'classifiers']">Detector judgements by version</a></li>
          <li>
            <a
              [routerLink]="[area, 'comparisons']"
              [queryParams]="{ status: 'Queued' }"
              data-testid="mi-ov-go-queued"
              >Queued comparisons</a
            >
          </li>
          <li><a [routerLink]="[area, 'declines']">Decline attribution</a></li>
        </ul>

        <div class="pair">
          <rk-section
            title="Switches"
            hint="Platform, capture and the buffer are this API process's; workers run in their own processes."
            testId="mi-ov-switches"
          >
            <rk-fact-grid [facts]="switchFacts()" [columns]="2" />
            <p class="small muted">
              The organisation switch is the layered key
              <a
                class="mono"
                [routerLink]="['/engine-config']"
                [queryParams]="{ search: key }"
                data-testid="mi-ov-config"
                >{{ key }}</a>. Buffered in this process: {{ num(s.bufferedInThisProcess) }} uses.
            </p>
          </rk-section>

          <rk-section title="Classifier in use" testId="mi-ov-classifier">
            <rk-fact-grid [facts]="classifierFacts()" [columns]="2" />
            <p class="small">
              <a
                [routerLink]="[area, 'classifiers', 'errors']"
                [queryParams]="{ version: s.currentClassifierVersion }"
                data-testid="mi-ov-version-link"
                >Detector error history of
                <span class="mono">{{ short(s.currentClassifierVersion) }}</span></a
              >
            </p>
            @if (versions().status === 'error' || versions().status === 'forbidden') {
              <rk-state [panel]="versions()" [compact]="true" (retry)="loadVersions()" />
            }
          </rk-section>
        </div>
      } @else if (store?.failure()) {
        <rk-state status="error" [message]="store!.failure()" (retry)="refresh()" />
      } @else {
        <rk-skeleton shape="kpis" [count]="6" label="Reading the status…" />
      }

      <rk-section
        title="Regime consumers"
        [count]="consumerRows().length"
        countNoun="consumers"
        hint="Every registered consumer, 0 when unused in the window — an unused consumer is information. A row opens its records."
        [flush]="true"
        testId="mi-ov-consumers"
      >
        <div rkToolbar class="toolbar" role="group" aria-label="Window">
          @for (w of windows; track w) {
            <button
              type="button"
              class="btn btn-sm"
              [class.btn-primary]="days() === w"
              [attr.aria-pressed]="days() === w"
              [attr.data-testid]="'mi-ov-days-' + w"
              (click)="setDays(w)"
            >
              {{ w === 1 ? '1 day' : w + ' days' }}
            </button>
          }
        </div>
        @if (consumers().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" />
        } @else if (consumers().status === 'ready' || consumers().status === 'empty') {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Regime consumers table">
            <table class="rk-table" data-testid="mi-ov-consumer-table">
              <caption class="sr-only">Records per consumer in the last {{ days() }} days</caption>
              <thead>
                <tr>
                  <th scope="col">Consumer</th>
                  <th scope="col">Kind</th>
                  <th scope="col" class="num">Records in window</th>
                  <th scope="col" class="num">Share</th>
                  <th scope="col">Last use (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of consumerRows(); track c.key) {
                  <tr [attr.data-testid]="'mi-ov-consumer-' + c.key">
                    <th scope="row">
                      <a [routerLink]="[area, 'records']" [queryParams]="{ consumer: c.key }">{{
                        label(c.key)
                      }}</a>
                      <span class="mono muted"> {{ c.key }}</span>
                    </th>
                    <td><rk-chip [label]="c.kind" size="sm" /></td>
                    <td class="num">{{ num(c.records) }}</td>
                    <td class="num">{{ share(c.records, consumerTotal()) }}</td>
                    <td>
                      @if (c.lastAtUtc) {
                        {{ stamp(c.lastAtUtc).replace(' UTC', '') }}
                        <span class="muted">· {{ ago(c.lastAtUtc) }}</span>
                      } @else {
                        <span class="muted">no use in the window</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="clock" style="padding: 6px 14px">
            Last {{ days() }} day{{ days() === 1 ? '' : 's' }} by decision time ·
            {{ num(consumerTotal()) }} records in all · shares derived from the
            {{ consumerRows().length }} rows shown
          </p>
          @if (store?.status() && consumerTotal() === 0) {
            <div style="padding: 0 14px 10px">
              <rk-state
                status="empty"
                [title]="noneWords().title"
                [message]="noneWords().message"
                [compact]="true"
              />
            </div>
          }
        } @else {
          <div style="padding: 0 14px">
            <rk-state [panel]="consumers()" permission="smx.read" (retry)="loadConsumers()" />
          </div>
        }
      </rk-section>

      <mi-limits [text]="store?.status()?.dataLimits" />
    </div>
  `,
})
export class MiOverviewPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly key = MI_ENABLED_KEY;
  readonly windows = WINDOWS;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly label = consumerLabel;
  readonly short = shortVersion;
  readonly share = shareOf;
  ago(iso: string): string {
    return age(iso);
  }

  readonly days = signal<number>(7);
  readonly consumers = signal<PanelState<RegimeConsumer[]>>(IDLE);
  readonly versions = signal<PanelState<RegimeVersionSummary[]>>(IDLE);
  readonly loading = computed(
    () =>
      this.consumers().status === 'loading' ||
      this.versions().status === 'loading' ||
      !!this.store?.loading(),
  );

  readonly consumerRows = computed(() =>
    [...(this.consumers().data ?? [])].sort(
      (a, b) => b.records - a.records || a.key.localeCompare(b.key),
    ),
  );
  readonly consumerTotal = computed(() => this.consumerRows().reduce((n, c) => n + c.records, 0));
  readonly noneWords = computed(() =>
    emptyWords(
      this.store?.off() ?? null,
      'No regime use recorded yet. Consumers note each use; the stream pass writes records every 30 s.',
    ),
  );

  readonly currentVersion = computed(() => {
    const v = this.store?.status()?.currentClassifierVersion;
    return (this.versions().data ?? []).find((x) => x.classifierVersion === v) ?? null;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.store?.status();
    if (!s) return [];
    const oldest = s.oldestPendingStagedUtc;
    return [
      { label: 'Records', value: num(s.records), caption: 'all time', testId: 'mi-kpi-records' },
      { label: 'Interpretations', value: num(s.interpretations), caption: 'later views, all time' },
      {
        label: 'Detector judgements',
        value: num(s.detectorErrors),
        caption: 'classifications judged',
        testId: 'mi-kpi-judgements',
      },
      {
        label: 'Queued comparisons',
        value: num(s.queuedComparisons),
        caption: 'waiting for the worker',
      },
      {
        label: 'Outbox pending',
        value: num(s.outboxPending),
        unit: 'uses',
        delta: s.outboxParked ? `${num(s.outboxParked)} parked` : undefined,
        deltaTone: s.outboxParked ? 'bad' : 'neutral',
        tone: s.outboxParked ? 'warn' : undefined,
        caption: 'staged, not yet written',
        testId: 'mi-kpi-outbox',
      },
      {
        label: 'Oldest pending',
        value: oldest ? age(oldest).replace(' ago', '') : 'none pending',
        caption: oldest ? `staged ${utcStamp(oldest)}` : 'the outbox is drained',
      },
    ];
  });

  readonly switchFacts = computed<RkFact[]>(() => {
    const s = this.store?.status();
    return [
      {
        label: 'Organisation',
        value: null,
        state: onOff(s?.enabled),
        hint: `${MI_ENABLED_KEY} — default off`,
        testId: 'mi-ov-sw-org',
      },
      {
        label: 'Platform (this API process)',
        value: null,
        state: onOff(s?.platformEnabled),
        testId: 'mi-ov-sw-platform',
      },
      {
        label: 'Capture (this API process)',
        value: null,
        state: onOff(s?.captureEnabled),
        testId: 'mi-ov-sw-capture',
      },
      {
        label: 'Capture breaker',
        value: null,
        state: s?.captureBreakerOpen
          ? { tone: 'bad', label: 'Open', hint: 'New uses are dropped until it closes.' }
          : { tone: 'ok', label: 'Closed' },
        aside: s ? `budget ${num(s.captureBudgetMs, 1)} ms per note` : undefined,
        testId: 'mi-ov-sw-breaker',
      },
    ];
  });

  readonly classifierFacts = computed<RkFact[]>(() => {
    const s = this.store?.status();
    const v = this.currentVersion();
    return [
      {
        label: 'Current version',
        value: s?.currentClassifierVersion ?? null,
        mono: true,
        wide: true,
        testId: 'mi-ov-current',
      },
      {
        label: 'Previous version',
        value: v?.previousVersion ?? null,
        mono: true,
        empty: v ? 'none (first version)' : 'not sent',
      },
      { label: 'First seen', value: v?.firstSeenUtc ? utcStamp(v.firstSeenUtc) : null },
      {
        label: 'Error rate',
        value: v ? errorRateText(v.errors, v.scorable, v.errorRate) : null,
        empty: 'no judgement of this version yet',
        testId: 'mi-ov-current-rate',
      },
    ];
  });

  constructor() {
    // Gap G1: a market.* push re-reads the consumer counts and the versions.
    inject(MarketActivityService, { optional: true })
      ?.changes('records')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.loadConsumers();
        this.loadVersions();
      });
  }

  ngOnInit(): void {
    const d = Number(this.route?.snapshot.queryParamMap.get('days'));
    if ((WINDOWS as readonly number[]).includes(d)) this.days.set(d);
    this.store?.ensure();
    this.loadConsumers();
    this.loadVersions();
  }

  refresh(): void {
    this.store?.load();
    this.loadConsumers();
    this.loadVersions();
  }

  setDays(d: number): void {
    this.days.set(d);
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      queryParams: { days: d === 7 ? null : d },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.loadConsumers();
  }

  loadConsumers(): void {
    this.consumers.set(LOADING);
    this.api.consumers(this.days()).subscribe({
      next: (r) => {
        this.consumers.set(envelopeState(r, 'The engine refused the consumers.', () => false));
      },
      error: (e) => this.consumers.set(failureState(e, 'Could not load the consumers.')),
    });
  }

  loadVersions(): void {
    this.versions.set(LOADING);
    this.api.classifierVersions().subscribe({
      next: (r) => this.versions.set(envelopeState(r, 'The engine refused the versions.')),
      error: (e) => this.versions.set(failureState(e, 'Could not load the versions.')),
    });
  }
}
