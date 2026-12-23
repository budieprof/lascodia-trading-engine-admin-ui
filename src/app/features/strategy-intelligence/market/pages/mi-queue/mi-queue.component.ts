import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import {
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
} from '@shared/components/research-kit';
import type { PanelStatus } from '@features/research-studio/model/panel-state';

import { SmxIdPickerComponent } from '../../../components/smx-id-picker/smx-id-picker.component';
import { MiRegimeChipComponent } from '../../components/mi-regime-chip/mi-regime-chip.component';
import {
  MARKET_AREA,
  MI_ENABLED_KEY,
  newIdempotencyKey,
  queueBody,
  queueFailure,
  regimeLabel,
  validateQueue,
  type QueueForm,
} from '../../model/market-logic';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import { MARKET_REGIMES, type MarketRegime } from '../../types/market.types';

const blankForm = (): QueueForm => ({
  source: 'account',
  tradingAccountId: '',
  portfolioBacktestRunId: '',
  strategyId: '',
  fromUtc: '',
  toUtc: '',
  policyKind: 'archetype',
  allowed: [],
  recognitionDelayBars: '0',
  mode: 'EntryGate',
  switchCostPerSwitch: '',
  unknownAllows: false,
  minConfidence: '',
});

/**
 * Queue a comparison (`/comparisons/new`, route rule smx.manage → `POST regime-comparisons`): a frozen regime-aware
 * policy against the same policy blind to the label. The status is read FIRST: with the organisation's switch off the
 * form is read-only behind the disabled state (the engine would answer HTTP 503 `-503` — "switched off", gap G5; a
 * refusal is HTTP 403 `-403`). The client mirrors `QueueRegimeComparisonCommandValidator`; the engine stays the authority
 * (`-11` shown in its words). Every submit carries an idempotency key (gap G4): one per form open, renewed only when the
 * request body changes, so a retried confirm answers the comparison it first queued instead of queueing a second.
 */
@Component({
  selector: 'app-mi-queue',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    MiRegimeChipComponent,
    SmxIdPickerComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <rk-page-shell
      eyebrow="Regime comparison · new"
      title="Queue a comparison"
      lede="Pick a frozen start and the aware policy to test. The worker writes the result; SMX proposes and never applies."
      [trail]="[{ label: 'Comparisons', route: [area, 'comparisons'] }, { label: 'New' }]"
      testId="mi-queue"
    >
      @if (!store?.status() && !store?.failure()) {
        <rk-state status="loading" title="Reading the module's switches…" />
      } @else if (switchedOff()) {
        <div data-testid="mi-queue-off">
          <rk-state
            status="disabled"
            [message]="
              'Switched off by an operator: ' +
              key +
              ' for your organisation. Nothing can be queued while it is off.'
            "
            (retry)="store?.load()"
          />
        </div>
      } @else if (store?.failure()) {
        <p class="notice warn" role="status" data-testid="mi-queue-unknown">
          ▲ The switch state could not be read ({{ store!.failure() }}). The engine still decides
          when you queue.
        </p>
      }

      <form
        (submit)="$event.preventDefault()"
        (input)="touched.set(true)"
        (change)="touched.set(true)"
        aria-label="Comparison request"
        data-testid="mi-queue-form"
      >
        <fieldset
          class="stack"
          [disabled]="switchedOff() || saving()"
          style="border: 0; padding: 0; margin: 0"
        >
          <rk-section
            title="1 · Source"
            hint="Exactly one: the account's opportunity stream, or a portfolio backtest's stored opportunities."
          >
            <div class="toolbar" role="radiogroup" aria-label="Source">
              <label class="f check"
                ><input
                  type="radio"
                  name="src"
                  value="account"
                  [(ngModel)]="f.source"
                  data-testid="mi-queue-src-account"
                />
                Account opportunity stream</label
              >
              <label class="f check"
                ><input
                  type="radio"
                  name="src"
                  value="backtest"
                  [(ngModel)]="f.source"
                  data-testid="mi-queue-src-backtest"
                />
                Portfolio backtest</label
              >
            </div>
            <div class="toolbar">
              @if (f.source === 'account') {
                <div class="f pick">
                  <app-smx-id-picker
                    kind="account"
                    label="Trading account"
                    name="acct"
                    [(ngModel)]="f.tradingAccountId"
                    testId="mi-queue-account"
                  />
                  @if (show() && p().tradingAccountId) {
                    <span class="err">{{ p().tradingAccountId }}</span>
                  }
                </div>
              } @else {
                <div class="f pick">
                  <app-smx-id-picker
                    kind="portfolioBacktest"
                    label="Portfolio backtest run"
                    name="run"
                    [(ngModel)]="f.portfolioBacktestRunId"
                    testId="mi-queue-run"
                  />
                  @if (show() && p().portfolioBacktestRunId) {
                    <span class="err">{{ p().portfolioBacktestRunId }}</span>
                  }
                </div>
              }
              <div class="f pick">
                <app-smx-id-picker
                  kind="strategy"
                  label="Strategy (optional — gate only this member)"
                  name="sid"
                  [(ngModel)]="f.strategyId"
                  testId="mi-queue-strategy"
                />
                @if (show() && p().strategyId) {
                  <span class="err">{{ p().strategyId }}</span>
                }
              </div>
            </div>
          </rk-section>

          <rk-section title="2 · Window" hint="UTC; at most 400 days.">
            <div class="toolbar">
              <label class="f"
                >From (UTC)<input
                  type="datetime-local"
                  class="input input-sm"
                  name="from"
                  [(ngModel)]="f.fromUtc"
                  data-testid="mi-queue-from"
                />
                @if (show() && p().fromUtc) {
                  <span class="err">{{ p().fromUtc }}</span>
                }
              </label>
              <label class="f"
                >To (UTC)<input
                  type="datetime-local"
                  class="input input-sm"
                  name="to"
                  [(ngModel)]="f.toUtc"
                  data-testid="mi-queue-to"
                />
                @if (show() && p().toUtc) {
                  <span class="err">{{ p().toUtc }}</span>
                }
              </label>
              @if (p().window) {
                <span class="err" role="alert" data-testid="mi-queue-window">{{ p().window }}</span>
              }
            </div>
          </rk-section>

          <rk-section title="3 · Aware policy">
            <div class="toolbar" role="radiogroup" aria-label="Aware policy">
              <label class="f check"
                ><input type="radio" name="pk" value="archetype" [(ngModel)]="f.policyKind" />
                Engine archetype gate (default)</label
              >
              <label class="f check"
                ><input
                  type="radio"
                  name="pk"
                  value="explicit"
                  [(ngModel)]="f.policyKind"
                  data-testid="mi-queue-explicit"
                />
                Explicit regimes per member</label
              >
            </div>
            @if (f.policyKind === 'explicit') {
              @for (a of f.allowed; track $index; let i = $index) {
                <div class="toolbar" [attr.data-testid]="'mi-queue-member-' + i">
                  <label class="f"
                    >Member (s + strategy id)<input
                      class="input input-sm mono"
                      [name]="'m' + i"
                      [(ngModel)]="a.member"
                      placeholder="s42"
                  /></label>
                  <fieldset class="toolbar" style="border: 0; padding: 0; margin: 0">
                    <legend class="f">May trade in</legend>
                    @for (g of regimes; track g) {
                      <label class="f check"
                        ><input
                          type="checkbox"
                          [name]="'m' + i + g"
                          [checked]="a.regimes.includes(g)"
                          (change)="toggle(i, g)" />
                        <mi-regime-chip [regime]="g" size="sm"
                      /></label>
                    }
                  </fieldset>
                  <button type="button" class="btn btn-sm" (click)="removeMember(i)">
                    Remove {{ a.member || 'member' }}
                  </button>
                </div>
              }
              <button
                type="button"
                class="btn btn-sm"
                data-testid="mi-queue-add-member"
                (click)="addMember()"
              >
                Add a member
              </button>
              @if (show() && p().allowed) {
                <p class="err">{{ p().allowed }}</p>
              }
            }
          </rk-section>

          <rk-section title="4 · Mode and terms">
            <div class="toolbar" role="radiogroup" aria-label="Mode">
              <label class="f check"
                ><input type="radio" name="mode" value="EntryGate" [(ngModel)]="f.mode" /> Entry
                gate</label
              >
              <label class="f check"
                ><input
                  type="radio"
                  name="mode"
                  value="GateAndFlatten"
                  [(ngModel)]="f.mode"
                  data-testid="mi-queue-flatten"
                />
                Gate and flatten</label
              >
            </div>
            <p class="small muted">
              Entry gate refuses new entries while the label is disallowed; open positions run to
              their own exit. Gate and flatten also closes them at the last mark before the switch —
              those forced exits are HYPOTHETICAL fills.
            </p>
            <div class="toolbar">
              <label class="f"
                >Recognition delay (bars, 0–100)<input
                  class="input input-sm"
                  name="delay"
                  inputmode="numeric"
                  [(ngModel)]="f.recognitionDelayBars"
                  data-testid="mi-queue-delay"
                />
                @if (show() && p().recognitionDelayBars) {
                  <span class="err">{{ p().recognitionDelayBars }}</span>
                }
              </label>
              <label class="f"
                >Switch cost per switch (blank = member's round trip)<input
                  class="input input-sm"
                  name="cost"
                  inputmode="decimal"
                  [(ngModel)]="f.switchCostPerSwitch"
                />
                @if (show() && p().switchCostPerSwitch) {
                  <span class="err">{{ p().switchCostPerSwitch }}</span>
                }
              </label>
              <label class="f"
                >Minimum confidence (0–1, blank = none)<input
                  class="input input-sm"
                  name="conf"
                  inputmode="decimal"
                  [(ngModel)]="f.minConfidence"
                />
                @if (show() && p().minConfidence) {
                  <span class="err">{{ p().minConfidence }}</span>
                }
              </label>
              <label class="f check"
                ><input type="checkbox" name="unk" [(ngModel)]="f.unknownAllows" /> An unknown label
                allows entry (default: refuse)</label
              >
            </div>
          </rk-section>
        </fieldset>

        <div class="toolbar" style="margin-top: 12px">
          <rk-confirm-action
            label="Queue the comparison…"
            title="Queue a regime comparison"
            summary="Queues one aware-vs-blind comparison."
            [changes]="['Queues one comparison; the worker writes its result']"
            [unchanged]="[
              'No strategy, gate, order or risk changes; SMX proposes and never applies',
            ]"
            undo="None: a queued comparison cannot be withdrawn."
            confirmLabel="Queue it"
            variant="primary"
            [busy]="saving()"
            busyLabel="Queuing…"
            [disabled]="switchedOff() || hasProblems()"
            testId="mi-queue-submit"
            (confirmed)="submit()"
          />
          <a class="btn btn-sm" [routerLink]="[area, 'comparisons']">Cancel</a>
          @if (touched() && hasProblems()) {
            <span class="small muted">Fix the fields above first.</span>
          }
        </div>
        <span class="sr-only" aria-live="polite">{{
          touched() && hasProblems() ? 'Some fields need a fix.' : ''
        }}</span>
      </form>

      @if (failure(); as fl) {
        <div data-testid="mi-queue-failure">
          @if (fl.status === 'disabled') {
            <rk-state status="disabled" [message]="fl.message" (retry)="store?.load()" />
          } @else if (fl.status === 'forbidden') {
            <rk-state
              status="noPermission"
              permission="smx.manage"
              why="queueing a comparison writes a request"
            />
          } @else if (fl.status === 'notFound') {
            <rk-state status="hidden" [message]="fl.message" />
          } @else {
            <rk-state status="error" [message]="fl.message" />
          }
        </div>
      }
    </rk-page-shell>
  `,
})
export class MiQueuePageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly key = MI_ENABLED_KEY;
  readonly regimes = MARKET_REGIMES;
  readonly label = regimeLabel;

  f: QueueForm = blankForm();
  readonly saving = signal(false);
  readonly touched = signal(false);
  readonly failure = signal<{ status: PanelStatus; message: string } | null>(null);
  /** Re-evaluated on each change detection (the form fields are plain ngModel bindings). */
  p() {
    return validateQueue(this.f);
  }
  hasProblems(): boolean {
    return Object.keys(this.p()).length > 0;
  }
  /** Show per-field problems only once a field was edited (no error before anything is typed). */
  show(): boolean {
    return this.touched();
  }

  /** Off only when the status was READ and the organisation's switch is off. */
  readonly switchedOff = computed(() => !!this.store?.status() && !this.store!.orgEnabled());

  ngOnInit(): void {
    this.store?.ensure();
    const q = this.route?.snapshot.queryParamMap;
    const acct = q?.get('tradingAccountId');
    const run = q?.get('portfolioBacktestRunId');
    const sid = q?.get('strategyId');
    if (acct) this.f.tradingAccountId = acct;
    if (run) {
      this.f.source = 'backtest';
      this.f.portfolioBacktestRunId = run;
    }
    if (sid) this.f.strategyId = sid;
  }

  addMember(): void {
    this.touched.set(true);
    const sid = this.f.strategyId.trim();
    this.f.allowed = [...this.f.allowed, { member: sid ? `s${sid}` : '', regimes: [] }];
  }

  removeMember(i: number): void {
    this.f.allowed = this.f.allowed.filter((_, k) => k !== i);
  }

  toggle(i: number, g: MarketRegime): void {
    const a = this.f.allowed[i];
    a.regimes = a.regimes.includes(g) ? a.regimes.filter((x) => x !== g) : [...a.regimes, g];
  }

  /** Gap G4: the key of this form open, and the body it was last sent with. */
  private idempotencyKey = newIdempotencyKey('mi-queue');
  private sentBody: string | null = null;

  submit(): void {
    this.touched.set(true);
    if (this.hasProblems() || this.saving() || this.switchedOff()) return;
    this.saving.set(true);
    this.failure.set(null);
    const body = queueBody(this.f);
    const signature = JSON.stringify(body);
    if (this.sentBody !== null && this.sentBody !== signature)
      this.idempotencyKey = newIdempotencyKey('mi-queue');
    this.sentBody = signature;
    this.api.queueComparison({ ...body, idempotencyKey: this.idempotencyKey }).subscribe({
      next: (r) => {
        this.saving.set(false);
        if (r?.status && typeof r.data === 'number') {
          this.router.navigate([MARKET_AREA, 'comparisons', r.data]).catch(() => undefined);
        } else {
          const fl = queueFailure(r);
          this.failure.set(fl);
          // The org switch was turned off since the status read: re-read it so the page leads with that.
          if (fl.status === 'disabled') this.store?.load();
        }
      },
      error: (e) => {
        this.saving.set(false);
        const fl = queueFailure(e);
        this.failure.set(fl);
        // HTTP 503 -503: switched off since the status read — re-read it so the page leads with that.
        if (fl.status === 'disabled') this.store?.load();
      },
    });
  }
}
