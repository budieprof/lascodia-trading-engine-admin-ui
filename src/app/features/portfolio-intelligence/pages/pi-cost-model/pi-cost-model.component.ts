import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  num,
  shortSha,
  spaced,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { costMismatchCount, memberMismatch, utc } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { AccountCostModelView } from '../../types/pi.types';

/**
 * The account's own cost model (plan §5.4, NFR-P05): for every bound member, the `CostModelStamp` v4 key a replay of it
 * on THIS account must use (this account as the swap venue, its swap policy, commission, TCA maturity) and whether the
 * strategy's backtest evidence carries the same key. A mismatch is labelled in the engine's words: a replay on another
 * key is labelled and cannot back a P3 decision.
 */
@Component({
  selector: 'app-pi-cost-model',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    PiStateComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .key {
        overflow-wrap: anywhere;
      }
      .what {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-section
      title="Per-account cost model"
      [level]="3"
      hint="Which costs a replay on THIS account must use — this account as the swap venue, its swap policy, its commission and TCA maturity — and whether each member's backtest evidence was priced on the same key. Evidence on another key is labelled and cannot back a P3 decision."
      testId="pi-cm-section"
    >
      <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
      <div class="pi-stack">
        <app-pi-state
          [state]="state()"
          shape="table"
          [count]="3"
          loadingLabel="Loading the cost model…"
          emptyText="No member is bound to this account — the cost model lists one row per bound member and symbol."
          (retry)="load()"
        />
        @if (view(); as v) {
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Cost model"
            [asOf]="v.resolvedAtUtc"
            [source]="'resolved by the engine · CostModelStamp v' + v.stampVersion"
          />
          <div data-testid="pi-cm-summary">
            <rk-fact-grid [facts]="facts()" [columns]="4" />
          </div>
          <p class="what" data-testid="pi-cm-mismatches" [class.warn]="mismatches() > 0">
            {{
              mismatches() === 0
                ? 'Every member’s evidence carries the account’s key.'
                : mismatches() + ' member(s) whose evidence is on another key (labelled below).'
            }}
          </p>
          @if (v.members.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Member cost models table"
            >
              <table class="rk-table" data-testid="pi-cm-members">
                <caption class="sr-only"> Cost model per bound member and symbol </caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Evidence</th>
                    <th scope="col">Account key</th>
                    <th scope="col">Whose swap</th>
                    <th scope="col">Commission</th>
                    <th scope="col">TCA</th>
                    <th scope="col">Evidence key</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of v.members; track $index) {
                    <tr
                      [attr.data-testid]="'pi-cm-row-' + (m.strategyId ?? 'none') + '-' + m.symbol"
                    >
                      <td>
                        @if (m.strategyId) {
                          <a [routerLink]="['/strategies', m.strategyId]"
                            >Strategy #{{ m.strategyId }}</a
                          >
                        } @else {
                          —
                        }
                        · {{ m.symbol }}
                      </td>
                      <td>
                        @if (label(m); as l) {
                          <rk-chip tone="warn" label="Mismatch" size="sm" [hint]="l" />
                          <span class="sub">{{ l }}</span>
                        } @else {
                          <rk-chip tone="ok" label="Matches evidence" size="sm" />
                        }
                      </td>
                      <td class="key">
                        <code>{{ m.costModelKey }}</code>
                        <span class="sub">{{ m.description }}</span>
                      </td>
                      <td
                        ><code>{{ m.swapSource }}</code></td
                      >
                      <td [attr.title]="m.commission ?? null">{{
                        commissionText(m.commission)
                      }}</td>
                      <td>
                        {{
                          m.tcaPriced === null
                            ? 'unknown'
                            : m.tcaPriced
                              ? 'TCA-priced'
                              : 'not TCA-priced'
                        }}
                      </td>
                      <td class="key">
                        @if (m.evidenceKey) {
                          <code>{{ m.evidenceKey }}</code>
                        } @else {
                          <span class="muted">none</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </div>
    </rk-section>
  `,
})
export class PiCostModelPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly label = memberMismatch;
  readonly state = signal<PanelState<AccountCostModelView>>(LOADING);
  readonly loading = signal(false);
  readonly view = computed(() => {
    const s = this.state();
    return s.status === 'ready' || s.status === 'empty' ? s.data : null;
  });
  readonly mismatches = computed(() => costMismatchCount(this.view()));

  readonly kpis = computed<RkKpi[]>(() => {
    const v = this.view();
    if (!v) return [];
    const n = v.members.length;
    const bad = this.mismatches();
    const strategies = new Set(v.members.map((m) => m.strategyId).filter((x) => x !== null)).size;
    return [
      {
        label: 'Members',
        value: num(n),
        unit: 'rows',
        caption: `${num(strategies)} strategies × their symbols`,
      },
      {
        label: 'On the account’s key',
        value: num(n - bad),
        unit: `of ${num(n)}`,
        caption: 'evidence priced on this account’s costs',
      },
      {
        label: 'Mismatched',
        value: num(bad),
        unit: `of ${num(n)}`,
        caption: bad ? 'cannot back a P3 decision' : 'none',
        tone: bad > 0 ? 'warn' : undefined,
      },
      {
        label: 'TCA-priced',
        value: num(v.members.filter((m) => m.tcaPriced === true).length),
        unit: `of ${num(n)}`,
        caption: `${v.members.filter((m) => m.tcaPriced === null).length} unknown`,
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const v = this.view();
    if (!v) return [];
    return [
      { label: 'Swap policy', value: v.accountSwapPolicy },
      { label: 'Stamp version', value: `v${v.stampVersion}`, hint: 'CostModelStamp version' },
      { label: 'Digest', value: shortSha(v.digest), mono: true, hint: v.digest },
      { label: 'Resolved', value: utc(v.resolvedAtUtc) },
    ];
  });

  /** `PerLotRoundTrip:7` → "7 · per lot round trip" (the engine's code stays in the cell's title). */
  commissionText(c: string | null): string {
    if (!c) return 'not sent';
    const i = c.lastIndexOf(':');
    if (i <= 0) return spaced(c);
    return `${c.slice(i + 1)} · ${spaced(c.slice(0, i)).toLowerCase()}`;
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('costModel').subscribe((t) => {
        if (
          !t.event ||
          t.event.tradingAccountId == null ||
          t.event.tradingAccountId === this.ctx.accountId()
        )
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.costModel(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(
          envelopeState(r, 'The engine refused the cost model.', (d) => !d?.members?.length),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the cost model.'));
      },
    });
  }
}
