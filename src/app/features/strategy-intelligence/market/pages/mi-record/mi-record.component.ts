import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkTone,
  RK_TONES,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiDimensionTableComponent } from '../../components/mi-dimension-table/mi-dimension-table.component';
import { MiInterpretationGridComponent } from '../../components/mi-interpretation-grid/mi-interpretation-grid.component';
import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import {
  MARKET_AREA,
  RI_PROGRAMMES,
  agreementOf,
  consumerLabel,
  modeState,
  parseInputs,
  pct,
  regimeLabel,
  shortVersion,
  newIdempotencyKey,
  staleState,
  stalenessText,
  strategyLabel,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import { MARKET_REGIMES, type MarketRegime, type RegimeRecord } from '../../types/market.types';

const NOTE_MAX = 2000;

interface Link {
  readonly kind: string;
  readonly text: string;
  readonly route: (string | number)[];
  readonly query?: Record<string, string | number>;
  readonly hint?: string;
  readonly testId?: string;
}

/**
 * One regime record (`GET regime-records/{id}?asOf`): what this consumer saw when it decided — the label, how sure and
 * how fresh, its inputs and the five dimensions — and every later view of the same label SIDE BY SIDE with it. Adding
 * an Operator view (`POST …/interpretations`, smx.manage, append-only) carries an idempotency key (gap G4): one per
 * draft — a retried confirm answers the first view; editing the draft or a successful write starts a new key. It is
 * allowed even while the module is off: the engine does not gate it. `-14` = hidden or missing, or recorded
 * after the chosen as-of.
 */
@Component({
  selector: 'app-mi-record',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiDimensionTableComponent,
    MiInterpretationGridComponent,
    MiLimitsComponent,
    MiOffNoticeComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    @if (state().status === 'loading' || state().status === 'idle') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="facts" [count]="9" label="Loading the regime record…" />
        <rk-skeleton shape="table" [count]="6" />
      </div>
    } @else if (!state().data) {
      <div class="stack">
        <div class="toolbar">
          <h2 style="margin: 0; font-size: 16px">Regime record #{{ id() }}</h2>
          <app-refresh-button (refresh)="load()" />
        </div>
        @if (state().status === 'notFound') {
          <rk-state status="hidden" [message]="hiddenWords()" data-testid="mi-rec-hidden">
            @if (asOf()) {
              <button
                type="button"
                class="btn btn-sm"
                data-testid="mi-rec-hidden-now"
                (click)="setAsOf(null)"
                >Back to now</button
              >
            }
          </rk-state>
        } @else {
          <rk-state
            [panel]="state()"
            permission="smx.read"
            why="reading a regime record needs it"
            (retry)="load()"
          />
        }
      </div>
    } @else {
      @let r = state().data!;
      <rk-page-shell
        [eyebrow]="
          'Regime record #' + r.id + ' · ' + r.consumerKey + ' · ' + r.symbol + ' ' + r.timeframe
        "
        [title]="title()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="3"
        [asOf]="asOf() ?? undefined"
        [source]="
          'engine record · known at ' +
          stamp(r.knownAtUtc) +
          (asOf() ? ' · read as of ' + stamp(asOf()) : '')
        "
        [rail]="true"
        railLabel="Related records and what this means"
        testId="mi-record"
        titleTestId="mi-record-title"
      >
        <ng-container rkStatus>
          <rk-chip [state]="mode(r.mode)" />
          @if (stale(r); as st) {
            <span data-testid="mi-record-stale"><rk-chip [state]="st" /></span>
          }
          <rk-chip
            kind="fact"
            key="v"
            [label]="short(r.classifierVersion)"
            [mono]="true"
            [hint]="r.classifierVersion"
          />
          <rk-chip [state]="agreement().state" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div rkNotice class="stack">
          <mi-off-notice subject="records" />
          <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
        </div>

        <rk-section
          title="The original and later views, side by side"
          [count]="r.interpretations.length"
          countNoun="later views"
          hint="The first column is the label as the consumer used it; it never changes. Each later view is kept beside it, in the order it became known."
          testId="mi-record-views"
        >
          <mi-interpretation-grid [record]="r" />
          @if (!r.interpretations.length) {
            <p class="muted small" data-testid="mi-record-no-views">
              No later view yet{{ asOf() ? ' as of ' + stamp(asOf()) : '' }}. Hindsight is written
              once the 3-bar horizon has closed.
            </p>
          }
        </rk-section>

        <rk-section title="Dimensions at the decision" testId="mi-record-dimensions">
          <mi-dimension-table [dimensionsJson]="r.dimensionsJson" />
        </rk-section>

        <rk-section
          title="Inputs"
          hint="What the classification rested on, as recorded."
          testId="mi-record-inputs"
        >
          @if (inputs(); as i) {
            <dl class="toolbar" style="gap: 6px 22px; margin: 0">
              @for (x of inputFacts(); track x.label) {
                <div>
                  <dt class="f">{{ x.label }}</dt>
                  <dd style="margin: 0" [class.mono]="x.mono">{{ x.value }}</dd>
                </div>
              }
            </dl>
          } @else {
            <p class="muted small">The inputs payload was not sent or could not be read.</p>
          }
          <details>
            <summary>Raw inputs (JSON as sent)</summary>
            <pre class="raw" data-testid="mi-record-raw">{{ r.inputsJson }}</pre>
          </details>
        </rk-section>

        <rk-section
          title="Add your view"
          hint="An Operator interpretation beside this record. Append-only: a later view can be added, never removed."
          testId="mi-record-add"
        >
          @if (!canManage) {
            <rk-state
              status="noPermission"
              permission="smx.manage"
              why="adding a view writes an interpretation"
              [compact]="true"
              data-testid="mi-record-add-denied"
            />
          } @else {
            <form class="toolbar" (submit)="$event.preventDefault()" aria-label="Your view">
              <label class="f"
                >Regime (optional)
                <select
                  class="input input-sm"
                  name="regime"
                  [(ngModel)]="regime"
                  (ngModelChange)="newDraft()"
                  data-testid="mi-record-add-regime"
                >
                  <option [ngValue]="null">no regime, note only</option>
                  @for (g of regimes; track g) {
                    <option [ngValue]="g">{{ label(g) }}</option>
                  }
                </select>
              </label>
              <label class="f" style="flex: 1 1 320px"
                >Note ({{ note().length }} / {{ noteMax }})
                <textarea
                  class="input"
                  rows="3"
                  name="note"
                  [maxlength]="noteMax"
                  [ngModel]="note()"
                  (ngModelChange)="note.set($event); noteTouched.set(true); newDraft()"
                  data-testid="mi-record-add-note"
                ></textarea>
                @if (noteTouched() && noteProblem()) {
                  <span class="err">{{ noteProblem() }}</span>
                }
              </label>
              <rk-confirm-action
                label="Add this view…"
                title="Add an Operator interpretation"
                summary="Adds your view beside this record."
                [changes]="[
                  'Adds an Operator interpretation beside record #' +
                    r.id +
                    (regime ? ' reading ' + label(regime) : ' (note only)'),
                ]"
                [unchanged]="['The record itself, any strategy, model or order']"
                undo="None: append-only. A later view can be added, never removed."
                confirmLabel="Add the view"
                variant="primary"
                [busy]="saving()"
                busyLabel="Adding…"
                [disabled]="!!noteProblem()"
                testId="mi-record-add-start"
                (confirmed)="add()"
              />
            </form>
            @if (writeError(); as w) {
              <rk-state
                [status]="w.status === 'notFound' ? 'hidden' : 'error'"
                [message]="w.message"
                [compact]="true"
                data-testid="mi-record-add-error"
              />
            }
            @if (added()) {
              <p class="notice" role="status" data-testid="mi-record-added"
                >Added interpretation #{{ added() }}; re-read as of now.</p
              >
            }
          }
        </rk-section>

        <mi-limits [text]="limits()" />

        <ng-container rkRail>
          <rk-section title="Related records" [count]="links().length" countNoun="links">
            <ul class="links" data-testid="mi-record-links">
              @for (l of links(); track l.text) {
                <li>
                  <span class="k">{{ l.kind }}</span>
                  <a
                    [routerLink]="l.route"
                    [queryParams]="l.query ?? {}"
                    [attr.data-testid]="l.testId ?? null"
                    >{{ l.text }}</a
                  >
                  @if (l.hint) {
                    <span class="hint">{{ l.hint }}</span>
                  }
                </li>
              }
            </ul>
          </rk-section>
          <rk-section
            title="What this means"
            hint="Read from this record only."
            testId="mi-record-hints"
          >
            <ul class="hints">
              @for (h of hints(); track $index) {
                <li
                  ><span aria-hidden="true">{{ glyph(h.tone) }}</span
                  ><span>{{ h.text }}</span></li
                >
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance">
            <div class="prov">
              <rk-chip kind="fact" key="record" [label]="'#' + r.id" [mono]="true" />
              <rk-chip kind="fact" key="classifier" [label]="r.classifier" />
              <rk-chip kind="fact" key="key" [label]="r.classificationKey" [mono]="true" />
              <rk-chip kind="fact" key="known" [label]="stamp(r.knownAtUtc)" />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class MiRecordPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly regimes = MARKET_REGIMES;
  readonly noteMax = NOTE_MAX;
  readonly stamp = utcStamp;
  readonly label = regimeLabel;
  readonly short = shortVersion;
  readonly mode = modeState;
  readonly stale = staleState;
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);

  readonly id = signal(0);
  readonly asOf = signal<string | null>(null);
  readonly state = signal<PanelState<RegimeRecord>>(IDLE);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly added = signal<number | null>(null);
  readonly writeError = signal<{ status: string; message: string } | null>(null);
  regime: MarketRegime | null = null;
  readonly note = signal('');
  readonly noteTouched = signal(false);
  /** Gap G4: one key per draft of the view. */
  private idempotencyKey = newIdempotencyKey('mi-view');
  readonly sname = computed(() => {
    const r = this.state().data;
    return r ? strategyLabel(r.strategyId, r.strategyName, r.strategyNameState) : null;
  });

  constructor() {
    // Gap G1: a later view (or a person's) re-reads the record — never while viewing a past as-of.
    inject(MarketActivityService, { optional: true })
      ?.changes('records')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.asOf() && !this.saving()) this.load();
      });
  }

  /** The draft changed: a new view, so a new key. */
  newDraft(): void {
    this.idempotencyKey = newIdempotencyKey('mi-view');
  }

  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }

  readonly agreement = computed(() => agreementOf(this.state().data?.interpretations));
  readonly inputs = computed(() => parseInputs(this.state().data?.inputsJson));
  readonly limits = computed(
    () => this.inputs()?.dataLimits ?? this.store?.status()?.dataLimits ?? null,
  );
  readonly hiddenWords = computed(() =>
    this.asOf()
      ? `Hidden from you or does not exist — or recorded after the as-of you chose (${utcStamp(this.asOf())}).`
      : 'Hidden from you or does not exist.',
  );

  readonly title = computed(() => {
    const r = this.state().data;
    if (!r) return '';
    const at = utcStamp(r.atUtc);
    return r.regime
      ? `${regimeLabel(r.regime)} at ${at} for ${consumerLabel(r.consumerKey)}`
      : `No classification at ${at} for ${consumerLabel(r.consumerKey)}`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: RkCrumb[] = [{ label: 'Regime history', route: [MARKET_AREA, 'records'] }];
    if (r.strategyId)
      out.push({
        kind: 'Strategy',
        label: this.sname() ?? `#${r.strategyId}`,
        route: ['/strategies', r.strategyId],
      });
    if (r.mlModelId)
      out.push({ kind: 'Model', label: `#${r.mlModelId}`, route: ['/ml-models', r.mlModelId] });
    if (r.tradingAccountId)
      out.push({
        kind: 'Account',
        label: `#${r.tradingAccountId}`,
        route: ['/trading-accounts', r.tradingAccountId],
      });
    out.push({ kind: 'Record', label: `#${r.id}` });
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    return [
      { label: 'Decided', value: utcStamp(r.atUtc) },
      {
        label: 'Classified',
        value: r.classifiedAtUtc ? utcStamp(r.classifiedAtUtc) : null,
        aside: stalenessText(r),
        empty: r.regime ? 'not sent' : 'no classification',
        testId: 'mi-record-fresh',
      },
      {
        label: 'Confidence · uncertainty',
        value:
          r.confidence === null && r.uncertainty === null
            ? null
            : `${pct(r.confidence)} · ${pct(r.uncertainty)}`,
      },
      { label: 'Classifier', value: r.classifierVersion, mono: true, aside: r.classifier },
      { label: 'Snapshot', value: r.snapshotId ?? null, empty: 'none' },
      { label: 'Classification key', value: r.classificationKey, mono: true },
      { label: 'Effect', value: r.effect, empty: 'not recorded', wide: true },
      { label: 'Opportunity', value: r.opportunityId, mono: true, empty: 'none' },
      { label: 'Known at', value: utcStamp(r.knownAtUtc) },
    ];
  });

  readonly inputFacts = computed(() => {
    const i = this.inputs();
    if (!i) return [];
    return [
      { label: 'ADX', value: num(i.adx ?? null, 2), mono: false },
      { label: 'ATR', value: num(i.atr ?? null, 5), mono: false },
      { label: 'Volatility score', value: num(i.volatilityScore ?? null, 3), mono: false },
      { label: 'Source', value: i.source ?? 'not sent', mono: true },
      {
        label: 'Coverage',
        value: i.coverageSeconds == null ? 'not sent' : duration(i.coverageSeconds),
        mono: false,
      },
      { label: 'Unknown because', value: i.unknownReason ?? '—', mono: false },
    ];
  });

  readonly links = computed<Link[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: Link[] = [];
    if (r.strategyId) {
      out.push({
        kind: 'Strategy',
        text: this.sname() ?? `#${r.strategyId}`,
        route: ['/strategies', r.strategyId],
      });
      out.push({
        kind: 'SX-4 dossier',
        text: 'Strategy dossier',
        route: ['/strategy-intelligence/dossier/strategies', r.strategyId],
      });
      out.push({
        kind: 'SX-6 timeline',
        text: 'Investigation timeline',
        route: ['/strategy-intelligence/investigations/strategies', r.strategyId],
      });
      out.push({
        kind: 'SX-5',
        text: 'Execution decomposition',
        route: ['/strategy-intelligence/execution/strategy'],
        query: { strategyId: r.strategyId },
      });
    }
    if (r.mlModelId)
      out.push({
        kind: 'Model',
        text: `ML model #${r.mlModelId}`,
        route: ['/ml-models', r.mlModelId],
      });
    if (r.tradeSignalId)
      out.push({
        kind: 'Signal',
        text: `Trade signal #${r.tradeSignalId}`,
        route: ['/trade-signals', r.tradeSignalId],
      });
    if (r.tradingAccountId) {
      out.push({
        kind: 'Account',
        text: `Trading account #${r.tradingAccountId}`,
        route: ['/trading-accounts', r.tradingAccountId],
      });
      out.push({
        kind: 'PI opportunity stream',
        text: `Account #${r.tradingAccountId} opportunities`,
        route: ['/portfolio-intelligence/accounts', r.tradingAccountId, 'opportunities'],
        hint: 'needs portfolio.read',
      });
    }
    out.push({
      kind: 'Classifier version',
      text: shortVersion(r.classifierVersion),
      route: [MARKET_AREA, 'classifiers', 'errors'],
      query: { version: r.classifierVersion },
    });
    out.push({
      kind: 'Detector judgement',
      text: 'The judgement of this classification',
      route: [MARKET_AREA, 'classifiers', 'errors'],
      query: {
        version: r.classifierVersion,
        classificationKey: r.classificationKey,
        ...(this.asOf() ? { asOf: this.asOf()! } : {}),
      },
      testId: 'mi-record-judgement-link',
    });
    out.push({
      kind: 'Same classification',
      text: 'Every consumer that used this classification',
      route: [MARKET_AREA, 'records'],
      query: {
        classificationKey: r.classificationKey,
        ...(this.asOf() ? { asOf: this.asOf()! } : {}),
      },
      testId: 'mi-record-classification-link',
    });
    out.push({
      kind: 'Research Intelligence',
      text: 'Market Intelligence programme (RI)',
      route: [RI_PROGRAMMES],
      hint: 'needs intel.read',
    });
    return out;
  });

  readonly hints = computed<{ tone: RkTone; text: string }[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: { tone: RkTone; text: string }[] = [];
    const cov = this.inputs()?.coverageSeconds;
    if (r.regime === null)
      out.push({
        tone: 'warn',
        text: 'No classification was available: the consumer decided without a regime label.',
      });
    else if (r.isStale)
      out.push({
        tone: 'warn',
        text: `Stale when used: classified ${duration(r.stalenessSeconds)} before the decision${cov != null ? `, beyond the ${duration(cov)} coverage` : ''}.`,
      });
    const a = this.agreement();
    if (a.disagree)
      out.push({
        tone: 'info',
        text: `${a.disagree} later view${a.disagree === 1 ? '' : 's'} read the label differently; the record stays as it was used.`,
      });
    else if (a.agree)
      out.push({
        tone: 'ok',
        text: 'Every later view that compared agrees with the recorded label.',
      });
    if (r.mode === 'Live')
      out.push({
        tone: 'accent',
        text: 'Taken on a live account: this label shaped a live decision.',
      });
    return out.slice(0, 3);
  });

  /** The engine's rule: a note of 1..2000 characters (shown only once something was typed). */
  readonly noteProblem = computed(() => {
    const n = this.note().trim().length;
    if (!n) return 'Write a note (1 to 2,000 characters).';
    if (n > NOTE_MAX) return `The note is ${n} characters; at most 2,000.`;
    return null;
  });

  ngOnInit(): void {
    this.store?.ensure();
    const id = positiveId(this.route?.snapshot.paramMap.get('id'));
    this.id.set(id ?? 0);
    const a = asOfIso(this.route?.snapshot.queryParamMap.get('asOf'));
    if (a) this.asOf.set(a);
    this.load();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      queryParams: { asOf: a },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.load();
  }

  load(): void {
    if (!this.id()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a record id.' });
      return;
    }
    if (!this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.record(this.id(), this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the record.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the record.'));
      },
    });
  }

  add(): void {
    this.noteTouched.set(true);
    const note = this.note().trim();
    if (this.noteProblem() || this.saving()) return;
    this.saving.set(true);
    this.writeError.set(null);
    this.api
      .addInterpretation(this.id(), {
        regime: this.regime,
        note,
        idempotencyKey: this.idempotencyKey,
      })
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          if (r?.status) {
            this.added.set(r.data ?? null);
            this.note.set('');
            this.regime = null;
            this.noteTouched.set(false);
            this.newDraft();
            // Re-read as of now so the new view is beside the record.
            if (this.asOf()) this.setAsOf(null);
            else this.load();
          } else {
            this.writeError.set({
              status: r?.responseCode === '-14' ? 'notFound' : 'error',
              message: r?.message || 'The engine refused the view.',
            });
          }
        },
        error: (e) => {
          this.saving.set(false);
          this.writeError.set(writeFailure(e, 'Could not add the view.'));
        },
      });
  }
}
