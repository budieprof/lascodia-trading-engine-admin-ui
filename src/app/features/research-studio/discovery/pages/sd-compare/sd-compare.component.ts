import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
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
  KIND_LABELS,
  designDifference,
  parseSideBySide,
  type BlockDifference,
} from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import type { TradeComparison } from '../../types/sd.types';

/**
 * Compare (`/research-studio/builder/:designId/compare/:otherId`, FR-SD10): the rule difference block by block, signal
 * identity and fill identity apart, the first changed decision and side-by-side trades. The other design is the baseline
 * (usually the parent); this design is the change.
 */
@Component({
  selector: 'app-sd-compare',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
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
        <app-refresh-button [refreshing]="cmp().status === 'loading'" (refresh)="load()" />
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
          <rk-state [panel]="diffState()" (retry)="load()" />
        }
        <p class="side">
          <a [routerLink]="['/research-studio/builder', a()]">Open design #{{ a() }}</a> ·
          <a [routerLink]="['/research-studio/builder', b()]">open design #{{ b() }}</a>
        </p>
      </rk-section>

      <rk-section title="Trades side by side" testId="sd-compare-trades">
        @if (cmp().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" label="Comparing trades…" />
        } @else if (cmp().data; as c) {
          <app-sd-trades
            [comparison]="c"
            [leftLabel]="'Design #' + a()"
            [rightLabel]="'Design #' + b()"
          />
        } @else {
          <rk-state [panel]="cmp()" (retry)="load()" />
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class SdComparePageComponent implements OnInit {
  private readonly api = inject(SdApiService);
  private readonly route = inject(ActivatedRoute);

  readonly a = signal(0);
  readonly b = signal(0);
  readonly cmp = signal<PanelState<TradeComparison>>(LOADING);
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
    this.load();
  }

  load(): void {
    this.cmp.set(LOADING);
    this.api.compare(this.a(), this.b()).subscribe({
      next: (r) => {
        this.cmp.set(envelopeState(r, 'The engine refused the comparison.', () => false));
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => this.cmp.set(failureState(e, 'The comparison could not be read.')),
    });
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
