import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  utcStamp,
  type RkCrumb,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SdTradesComponent } from '../../components/sd-trades/sd-trades.component';
import {
  COMPARE_COST,
  KIND_LABELS,
  designDifference,
  exactWindow,
  parseSideBySide,
  utcDay,
  windowFromDates,
  windowQuery,
  type BlockDifference,
} from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import { SdContextService } from '../../services/sd-context.service';
import type { TradeComparison } from '../../types/sd.types';

/**
 * Compare (`/research-studio/builder/:designId/compare/:otherId`, FR-SD10): the rule difference block by block, signal
 * identity and fill identity apart, the first changed decision and side-by-side trades. The other design is the baseline
 * (usually the parent); this design is the change. The comparison RUNS both stored sources on a development window the
 * person chooses (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, UTC; required by the engine). It uses up looks at price history, so it
 * runs only when the person presses Compare: not on load, not on Refresh. It needs sd.build.
 */
@Component({
  selector: 'app-sd-compare',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    SdTradesComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    <rk-page-shell
      [eyebrow]="'Rule designs · #' + a() + ' against #' + b()"
      [title]="'Design #' + a() + ' against #' + b()"
      [trail]="trail()"
      [kpis]="kpis()"
      kpiLabel="Comparison at a glance"
      [asOf]="readAt()"
      [source]="'strategy-discovery/designs/' + a() + '/compare/' + b()"
      testId="sd-compare"
    >
      <ng-container rkActions>
        <app-refresh-button
          label="Refresh rule difference"
          [refreshing]="diffState().status === 'loading'"
          (refresh)="loadDiff()"
        />
      </ng-container>
      <p rkLede class="lede">
        Which rule changed, which decision changed first, and whether the trades differ because the
        signals did or only the fills.
      </p>

      <rk-section
        title="Rule difference"
        [hint]="'From design #' + b() + ' to design #' + a()"
        testId="sd-compare-diff"
      >
        @if (diffState().status === 'loading') {
          <rk-skeleton shape="table" [count]="3" />
        } @else if (diff(); as df) {
          <ul class="list">
            @for (x of df; track $index) {
              <li>
                <strong>{{ kindLabel(x.kind) }}</strong> <code>{{ x.blockId }}</code> —
                {{ text(x) }}
              </li>
            } @empty {
              <li class="muted">Identical in structure, parameters and locks.</li>
            }
          </ul>
        } @else {
          <rk-state [panel]="diffState()" (retry)="loadDiff()" />
        }
        <p class="side">
          <a [routerLink]="['/research-studio/builder', a()]">Open design #{{ a() }}</a> ·
          <a [routerLink]="['/research-studio/builder', b()]">open design #{{ b() }}</a>
        </p>
      </rk-section>

      <rk-section
        title="Trades side by side"
        hint="Both stored sources run on the window below, as development data only."
        testId="sd-compare-trades"
      >
        <div rkToolbar class="toolbar">
          <label class="small"
            >From (UTC)
            <input
              class="input"
              type="date"
              [ngModel]="from()"
              (ngModelChange)="edit(from, $event)"
              data-testid="sd-cmp-from"
          /></label>
          <label class="small"
            >To (UTC)
            <input
              class="input"
              type="date"
              [ngModel]="to()"
              (ngModelChange)="edit(to, $event)"
              data-testid="sd-cmp-to"
          /></label>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [disabled]="!ctx.canBuild() || !!windowProblem() || cmp().status === 'loading'"
            data-testid="sd-cmp-run"
            (click)="applyWindow()"
          >
            Compare
          </button>
        </div>
        @if (ctx.canBuild()) {
          <p class="side" data-testid="sd-cmp-cost">{{ cost }}</p>
        } @else {
          <p class="side" data-testid="sd-cmp-no-permission">
            You can read the rule difference. Comparing the trades runs both designs, so it needs
            the permission <code>sd.build</code>.
          </p>
        }
        @if (exact(); as x) {
          <p class="side" data-testid="sd-cmp-exact">
            The link names exact times: {{ stamp(x.fromUtc) }} → {{ stamp(x.toUtc) }}. If you change
            a date, whole days are used.
          </p>
        }
        @if (ctx.canBuild() && (from() || to()) && windowProblem(); as p) {
          <p class="side tone-warn" data-testid="sd-cmp-problem">{{ p }}</p>
        }
        @if (!ctx.canBuild()) {
          <!-- nothing to run -->
        } @else if (cmp().status === 'idle') {
          <rk-state
            status="empty"
            title="Not compared yet"
            [emptyText]="
              windowProblem()
                ? 'Choose a development window (UTC, at most 3,660 days) and press Compare.'
                : 'Press Compare to run both designs on this window.'
            "
          />
        } @else if (cmp().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" label="Comparing trades…" />
        } @else if (cmp().data; as c) {
          @if (ranOn(); as ran) {
            <p class="side" data-testid="sd-cmp-ran">
              This result is for {{ stamp(ran.fromUtc) }} → {{ stamp(ran.toUtc) }}.
              @if (datesChanged()) {
                The dates above have changed since; press Compare to run them.
              }
            </p>
          }
          <app-sd-trades
            [comparison]="c"
            [leftLabel]="'Design #' + a()"
            [rightLabel]="'Design #' + b()"
          />
        } @else {
          <rk-state [panel]="cmp()" [why]="cost" [showRetry]="false">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="!!windowProblem()"
              data-testid="sd-cmp-again"
              (click)="applyWindow()"
            >
              Compare again
            </button>
          </rk-state>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class SdComparePageComponent implements OnInit {
  private readonly api = inject(SdApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly ctx = inject(SdContextService);
  readonly cost = COMPARE_COST;

  readonly a = signal(0);
  readonly b = signal(0);
  readonly cmp = signal<PanelState<TradeComparison>>(IDLE);
  readonly from = signal('');
  readonly to = signal('');
  /** The exact times a link gave; an edited date drops them. */
  readonly exact = signal<{ fromUtc: string; toUtc: string } | null>(null);
  readonly window = computed(() => this.exact() ?? windowFromDates(this.from(), this.to()));
  /** The window the shown result ran on. */
  readonly ranOn = signal<{ fromUtc: string; toUtc: string } | null>(null);
  readonly datesChanged = computed(() => {
    const ran = this.ranOn();
    const w = this.window();
    return !!ran && ('problem' in w || w.fromUtc !== ran.fromUtc || w.toUtc !== ran.toUtc);
  });
  readonly windowProblem = computed(() => {
    const w = this.window();
    return 'problem' in w ? w.problem : null;
  });
  readonly diffState = signal<PanelState<BlockDifference[]>>(IDLE);
  readonly diff = computed(() =>
    this.diffState().status === 'ready' || this.diffState().status === 'empty'
      ? (this.diffState().data ?? [])
      : null,
  );
  readonly readAt = signal<string | null>(null);

  readonly trail = computed<RkCrumb[]>(() => [
    { kind: 'Design', label: `#${this.a()}`, route: ['/research-studio/builder', this.a()] },
    { kind: 'Against', label: `#${this.b()}`, route: ['/research-studio/builder', this.b()] },
    { label: 'Comparison' },
  ]);

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.cmp().data;
    if (!c) return [];
    const rows = parseSideBySide(c.sideBySideJson);
    const left = rows ? rows.filter((r) => r.left).length : null;
    const right = rows ? rows.filter((r) => r.right).length : null;
    return [
      {
        label: 'Signals',
        value: c.identity.signalsIdentical ? 'identical' : 'differ',
        caption: 'strategy.entry / exit calls, before the broker',
      },
      {
        label: 'Fills',
        value: c.identity.fillsIdentical ? 'identical' : 'differ',
        caption: 'what the broker model filled',
      },
      {
        label: `Trades of #${this.a()}`,
        value: left,
        caption: rows ? 'on the compared window' : 'trade list unavailable',
      },
      {
        label: `Trades of #${this.b()}`,
        value: right,
        caption: rows ? 'on the compared window' : 'trade list unavailable',
      },
      {
        label: 'Rule changes',
        value: this.diff()?.length ?? null,
        caption: 'blocks added, removed, replaced, re-parameterised or re-locked',
      },
    ];
  });

  ngOnInit(): void {
    const p = this.route.snapshot.paramMap;
    this.a.set(Number(p.get('designId')));
    this.b.set(Number(p.get('otherId')));
    const q = this.route.snapshot.queryParamMap;
    this.from.set(utcDay(q.get('from')));
    this.to.set(utcDay(q.get('to')));
    this.exact.set(exactWindow(q.get('from'), q.get('to')));
    this.loadDiff();
  }

  edit(date: WritableSignal<string>, value: string): void {
    this.exact.set(null);
    date.set(value);
  }
  stamp(iso: string): string {
    return utcStamp(iso);
  }

  /** Puts the window in the address (a shareable link) and runs the comparison. */
  applyWindow(): void {
    const w = this.window();
    if (!this.ctx.canBuild() || 'problem' in w || this.cmp().status === 'loading') return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: windowQuery(w),
      replaceUrl: true,
    });
    this.cmp.set(LOADING);
    this.ranOn.set(w);
    this.api.compare(this.a(), this.b(), w).subscribe({
      next: (r) => {
        this.cmp.set(envelopeState(r, 'The engine refused the comparison.', () => false));
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => this.cmp.set(failureState(e, 'The comparison could not be read.')),
    });
  }

  /** Reads the two stored designs; it runs nothing. */
  loadDiff(): void {
    this.diffState.set(LOADING);
    forkJoin([this.api.design(this.a()), this.api.design(this.b())]).subscribe({
      next: ([x, y]) => {
        if (x.status && x.data && y.status && y.data)
          this.diffState.set({
            status: 'ready',
            data: designDifference(y.data.design, x.data.design),
            message: null,
          });
        else {
          const bad = !x.status || !x.data ? x : y;
          const s = envelopeState(bad, 'A design could not be read.', () => false);
          this.diffState.set({
            status: s.status === 'ready' || s.status === 'empty' ? 'notFound' : s.status,
            data: null,
            message: s.message,
          });
        }
      },
      error: (e) => this.diffState.set(failureState(e, 'A design could not be read.')),
    });
  }

  kindLabel(k: string): string {
    return KIND_LABELS[k] ?? k;
  }
  text(x: BlockDifference): string {
    return x.change === 'added'
      ? `added ${x.after}`
      : x.change === 'removed'
        ? `removed ${x.before}`
        : x.change === 'replaced'
          ? `${x.before} → ${x.after}`
          : `${x.change === 'lock' ? 'lock' : 'parameters'} ${x.before} → ${x.after}`;
  }
}
