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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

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
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-cm-title">
      <div class="panel__head">
        <h2 id="pi-cm-title">Per-account cost model</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-rs-panel-state
        [state]="state()"
        emptyText="No member is bound to this account."
        (retry)="load()"
      />
      @if (view(); as v) {
        <dl class="kv" data-testid="pi-cm-summary">
          <dt>Swap policy</dt>
          <dd>{{ v.accountSwapPolicy }}</dd>
          <dt>Stamp version</dt>
          <dd>v{{ v.stampVersion }}</dd>
          <dt>Digest</dt>
          <dd>
            <code>{{ v.digest }}</code>
          </dd>
          <dt>Resolved</dt>
          <dd>{{ utc(v.resolvedAtUtc) }}</dd>
          <dt>Evidence</dt>
          <dd data-testid="pi-cm-mismatches" [class.warn]="mismatches() > 0">
            {{
              mismatches() === 0
                ? 'Every member’s evidence carries the account’s key.'
                : mismatches() + ' member(s) whose evidence is on another key (labelled below).'
            }}
          </dd>
        </dl>
        @if (v.members.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-cm-members">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Account key</th>
                  <th scope="col">Whose swap</th>
                  <th scope="col">Commission</th>
                  <th scope="col">TCA</th>
                  <th scope="col">Evidence key</th>
                  <th scope="col">Label</th>
                </tr>
              </thead>
              <tbody>
                @for (m of v.members; track $index) {
                  <tr [attr.data-testid]="'pi-cm-row-' + (m.strategyId ?? 'none') + '-' + m.symbol">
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
                      <code>{{ m.costModelKey }}</code><br /><span class="muted small">{{
                        m.description
                      }}</span>
                    </td>
                    <td>
                      <code>{{ m.swapSource }}</code>
                    </td>
                    <td>{{ m.commission ?? '—' }}</td>
                    <td>
                      {{
                        m.tcaPriced === null
                          ? 'unknown'
                          : m.tcaPriced
                            ? 'TCA-priced'
                            : 'not TCA-priced'
                      }}
                    </td>
                    <td>
                      @if (m.evidenceKey) {
                        <code>{{ m.evidenceKey }}</code>
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>
                      @if (label(m); as l) {
                        <span class="pill tone-warn">Mismatch</span>
                        <span class="small"> {{ l }}</span>
                      } @else {
                        <span class="pill tone-ok">Matches evidence</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>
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
