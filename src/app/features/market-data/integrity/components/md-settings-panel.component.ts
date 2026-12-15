import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { LscCanDirective } from '@core/auth/can.directive';
import { Permission } from '@core/auth/permissions.generated';
import { NotificationService } from '@core/notifications/notification.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { errorText, reportable } from '@features/iam/iam.logic';
import { iamResource } from '@features/iam/shared/iam-resource';
import { MarketDataIntegrityApiService } from '../md-integrity-api.service';
import {
  capAfter,
  envelopeOf,
  outcomeLabel,
  overrideDrafts,
  planOverrides,
  planSettings,
  rangeLabel,
  saveInterruption,
  shortKey,
  type SymbolOverrideDraft,
  type TriState,
} from '../md-integrity.logic';
import type {
  IntegritySetting,
  IntegritySettingOutcome,
  LiveFallbackChangedEvent,
  MarketDataIntegritySettings,
} from '../md-integrity.types';
import { MdReasonDialogComponent } from './md-reason-dialog.component';

const GROUPS = [
  { group: 'fallback', title: 'Live-price fallback', prefix: 'MarketData:LivePriceFallback:*' },
  {
    group: 'reconciliation',
    title: 'Stream reconciliation',
    prefix: 'MarketData:Reconciliation:*',
  },
] as const;

/**
 * Every live-price fallback and stream-reconciliation setting (engine `GET|PUT admin/md/live-price-fallback/settings`):
 * the effective value, the stored row, its layer (`platform` row or `default`), the default and range, plus the
 * per-symbol overrides. A save sends only what changed, with a mandatory reason; the console checks the same type,
 * range and cross-field rules the engine does before sending, and shows the engine's own refusal and the outcome of
 * each key (Applied, Unchanged, Queued for cooling-off). Read-only without `platform.marketdata.integrity.manage`.
 *
 * Risk-sensitive guard keys (engine `riskSensitive` + `tightness`, and every per-symbol bound) follow the engine's risk
 * flow: a LOOSENING needs `risk.loosen` (step-up / a second person where configured) and waits out the cooling-off
 * unless sent with `immediate` (break-glass). The editor marks them, warns before sending, refuses to send a loosening
 * without `risk.loosen`, sends loosening changes last, and words the engine's refusal (403), step-up (401) or two-person
 * parking (202 — accepted, not failed) — each of which stops the engine's key-by-key write where it happened.
 */
@Component({
  selector: 'app-md-settings-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LscCanDirective, MdReasonDialogComponent],
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    <section class="card" aria-labelledby="mdi-set-title" data-testid="mdi-settings">
      <header class="card-head">
        <h3 id="mdi-set-title">Settings</h3>
        <span class="hint"
          >platform layer · hot-reloaded: in effect within 30 s on every process</span
        >
        <span class="spacer"></span>
        <button
          type="button"
          class="btn btn-sm btn-secondary"
          (click)="reload()"
          [disabled]="settings.loading()"
        >
          {{ settings.loading() ? 'Loading…' : 'Reload' }}
        </button>
      </header>
      @if (stale()) {
        <p class="note warn notice" role="status" data-testid="mdi-set-stale">
          The settings were changed elsewhere while you were editing. Reload to see them (your
          unsaved edits are dropped).
        </p>
      }
      @if (!canManage()) {
        <p class="lead">Read-only: changes need platform.marketdata.integrity.manage.</p>
      }
      <p class="lead" data-testid="mdi-set-risk-note">
        <span class="chip warn">risk guard</span> Loosening one of these (a wider bound, fewer
        aligned pairs, more digits tolerance, an older secondary or reference, the spec requirement
        off, clearing a per-symbol bound) needs risk.loosen — with a fresh MFA sign-in or a second
        person where configured — and is held for the cooling-off (24 h) unless applied immediately
        (break-glass). Tightening applies at once.
      </p>
      @if (interruption(); as x) {
        <div
          class="note notice"
          [class.warn]="x.tone !== 'info'"
          [attr.role]="x.tone === 'info' ? 'status' : 'alert'"
          data-testid="mdi-set-interrupted"
        >
          <strong>{{ x.title }}</strong> {{ x.text }}
          <button type="button" class="btn btn-sm btn-ghost" (click)="interruption.set(null)">
            Dismiss
          </button>
        </div>
      }

      @if (settings.error() && !settings.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ settings.error() }}
        </p>
      } @else if (!settings.value()) {
        <p class="pad muted">Loading…</p>
      } @else {
        @for (g of groups; track g.group) {
          <h4 class="lead">
            <strong>{{ g.title }}</strong> <code>{{ g.prefix }}</code>
          </h4>
          <div class="table-wrap">
            <table class="grid" [attr.data-testid]="'mdi-set-' + g.group">
              <caption class="sr-only">
                {{
                  g.title
                }}
                settings
              </caption>
              <thead>
                <tr>
                  <th scope="col">Setting</th>
                  <th scope="col">Effective</th>
                  <th scope="col">Stored</th>
                  <th scope="col">Default</th>
                  <th scope="col">Range</th>
                  @if (canManage()) {
                    <th scope="col">New value</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (s of byGroup(g.group); track s.key) {
                  <tr [class.is-editing]="isChanged(s)">
                    <td>
                      <span class="ident">{{ short(s.key) }}</span>
                      @if (s.riskSensitive) {
                        <span
                          class="chip warn"
                          [title]="'Risk guard: ' + tightnessText(s.tightness)"
                          data-testid="mdi-risk-guard"
                          >risk guard</span
                        >
                      }
                      @if (loosens(s)) {
                        <span class="chip bad" data-testid="mdi-loosens">loosens</span>
                      }
                      <span class="sub">{{ s.description }}</span>
                    </td>
                    <td class="mono">{{ s.effective || '(none)' }}</td>
                    <td class="small">
                      @if (s.layer === 'platform') {
                        <span class="mono">{{ s.value || '(blank)' }}</span>
                        <span class="sub"><span class="chip info">platform</span></span>
                      } @else {
                        <span class="chip">default</span>
                      }
                    </td>
                    <td class="mono">{{ s.default || '(none)' }}</td>
                    <td class="small nowrap">{{ range(s) }}</td>
                    @if (canManage()) {
                      <td>
                        @if (s.type === 'bool') {
                          <select
                            class="select-sm"
                            [attr.aria-label]="'New value of ' + short(s.key)"
                            [ngModel]="valueOf(s)"
                            (ngModelChange)="setDraft(s, $event)"
                          >
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        } @else {
                          <input
                            class="input-sm"
                            [type]="s.type === 'int' || s.type === 'decimal' ? 'number' : 'text'"
                            [attr.step]="s.type === 'int' ? 1 : 'any'"
                            [attr.min]="s.min"
                            [attr.max]="s.max"
                            [attr.aria-label]="'New value of ' + short(s.key)"
                            [attr.aria-invalid]="!!fieldProblem(s)"
                            [attr.aria-describedby]="fieldProblem(s) ? 'mdi-err-' + s.key : null"
                            [attr.data-key]="s.key"
                            [ngModel]="valueOf(s)"
                            (ngModelChange)="setDraft(s, $event)"
                          />
                        }
                        @if (fieldProblem(s)) {
                          <span class="sub problem" [id]="'mdi-err-' + s.key" role="status">{{
                            fieldProblem(s)
                          }}</span>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        <h4 class="lead">
          <strong>Per-symbol overrides</strong> <code>MarketData:LivePriceFallback:Symbol:*</code>
        </h4>
        <p class="lead">
          Enabled switches the fallback for one symbol; a fixed divergence bound replaces the
          computed max(k × median spread, floor) and may not exceed DivergenceCapPips ({{ cap() }}
          pips after this save). The bound is a risk guard: raising or clearing one loosens it.
          Blank / inherit = the global settings.
        </p>
        <div class="table-wrap">
          <table class="grid" data-testid="mdi-set-symbols">
            <caption class="sr-only">
              Per-symbol overrides
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Fallback</th>
                <th scope="col">Fixed bound (pips) <span class="chip warn">risk guard</span></th>
                @if (canManage()) {
                  <th scope="col">Clear both</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (d of ovDrafts(); track $index; let i = $index) {
                <tr [class.is-off]="d.clear">
                  <td>
                    @if (d.isNew && canManage()) {
                      <input
                        class="input-sm"
                        maxlength="10"
                        aria-label="Symbol"
                        autocomplete="off"
                        [ngModel]="d.symbol"
                        (ngModelChange)="patchOv(i, { symbol: $event })"
                      />
                    } @else {
                      <span class="ident">{{ d.symbol }}</span>
                    }
                  </td>
                  <td>
                    @if (canManage()) {
                      <select
                        class="select-sm"
                        [attr.aria-label]="'Fallback for ' + (d.symbol || 'the new symbol')"
                        [disabled]="d.clear"
                        [ngModel]="d.enabled"
                        (ngModelChange)="patchOv(i, { enabled: $event })"
                      >
                        <option value="inherit">inherit</option>
                        <option value="on">on</option>
                        <option value="off">off</option>
                      </select>
                    } @else {
                      {{ d.enabled }}
                    }
                  </td>
                  <td>
                    @if (canManage()) {
                      <input
                        class="input-sm"
                        type="number"
                        step="any"
                        min="0.1"
                        [attr.max]="cap()"
                        placeholder="computed"
                        [attr.aria-label]="'Fixed bound for ' + (d.symbol || 'the new symbol')"
                        [disabled]="d.clear"
                        [ngModel]="d.maxDivergence"
                        (ngModelChange)="
                          patchOv(i, { maxDivergence: $event === null ? '' : '' + $event })
                        "
                      />
                    } @else {
                      {{ d.maxDivergence || 'computed' }}
                    }
                  </td>
                  @if (canManage()) {
                    <td>
                      @if (d.isNew) {
                        <button type="button" class="btn btn-sm btn-ghost" (click)="removeOv(i)">
                          Remove row
                        </button>
                      } @else {
                        <label class="check">
                          <input
                            type="checkbox"
                            [ngModel]="d.clear"
                            (ngModelChange)="patchOv(i, { clear: $event })"
                          />
                          <span class="sr-only">Clear the overrides of {{ d.symbol }}</span>
                        </label>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td colspan="4" class="muted small">No symbol has its own override.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="card-body">
          <div class="row">
            <button
              *lscCan="'platform.marketdata.integrity.manage'"
              type="button"
              class="btn btn-sm btn-secondary"
              (click)="addOv()"
            >
              Add a symbol override
            </button>
          </div>

          <details>
            <summary class="small">
              Rules a save must keep ({{ settings.value()!.rules.length }})
            </summary>
            <ul class="small muted">
              @for (r of settings.value()!.rules; track r) {
                <li>{{ r }}</li>
              }
            </ul>
          </details>

          @if (problems().length) {
            <ul class="errors" role="alert" data-testid="mdi-set-problems">
              @for (p of problems(); track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }

          <div class="actions-row" *lscCan="'platform.marketdata.integrity.manage'">
            <span class="small muted" data-testid="mdi-set-count"
              >{{ changeCount() }} change(s)</span
            >
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="changeCount() === 0 && !anyDraft()"
              (click)="discard()"
            >
              Discard
            </button>
            <button
              type="button"
              class="btn btn-primary"
              [disabled]="changeCount() === 0 || problems().length > 0"
              (click)="review()"
              data-testid="mdi-set-save"
            >
              Review and save…
            </button>
          </div>
        </div>
      }
    </section>

    @if (outcomes(); as out) {
      <section class="card" aria-labelledby="mdi-out-title" data-testid="mdi-set-outcomes">
        <header class="card-head">
          <h3 id="mdi-out-title">Last save</h3>
          <span class="hint">{{ outcomeSummary() }}</span>
          <span class="spacer"></span>
          <button type="button" class="btn btn-sm btn-ghost" (click)="outcomes.set(null)">
            Dismiss
          </button>
        </header>
        <div class="table-wrap">
          <table class="grid">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Value</th>
                <th scope="col">Outcome</th>
                <th scope="col">Engine</th>
              </tr>
            </thead>
            <tbody>
              @for (o of out; track o.key) {
                <tr>
                  <td class="mono">{{ o.key }}</td>
                  <td class="mono">{{ o.value || '(cleared)' }}</td>
                  <td>
                    <span class="chip" [class]="'chip ' + outcome(o).tone">{{
                      outcome(o).label
                    }}</span>
                  </td>
                  <td class="small">{{ o.message }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }

    <app-md-reason-dialog
      [open]="reviewing()"
      title="Save the integrity settings"
      [message]="'These go through the audited engine-configuration path, one entry per key, with your reason.'"
      confirmLabel="Save"
      tone="danger"
      [problems]="problems()"
      [busy]="busy()"
      [error]="saveError()"
      (confirmed)="save($event)"
      (cancelled)="reviewing.set(false)"
    >
      @if (loosening().length) {
        <div class="note warn" data-testid="mdi-set-loosening">
          <p class="small">
            <strong>Loosens risk guards:</strong> {{ loosening().join(', ') }}. The engine asks for
            risk.loosen (a fresh MFA sign-in or a second person where configured) and holds these
            for the cooling-off (24 h) — unless you apply them immediately below. They are sent
            last: if the engine refuses or parks one, the changes before it are applied and the rest
            are not.
          </p>
          <label class="check small">
            <input
              type="checkbox"
              [ngModel]="immediate()"
              (ngModelChange)="immediate.set($event)"
              [disabled]="!canLoosen()"
              data-testid="mdi-set-immediate"
            />
            Apply immediately (break-glass): skip the cooling-off; the audit row is flagged
          </label>
        </div>
      }
      <ul class="small" data-testid="mdi-set-review">
        @for (c of plan().changes; track c.key) {
          <li>
            <code>{{ short(c.key) }}</code
            >: {{ effectiveOf(c.key) }} → <strong>{{ c.value }}</strong>
          </li>
        }
        @for (o of ovPlan().changes; track o.symbol) {
          <li>
            <code>{{ o.symbol }}</code
            >:
            @if (o.clear) {
              clear both overrides (back to the global settings)
            } @else {
              @if (o.enabled !== undefined) {
                fallback <strong>{{ o.enabled ? 'on' : 'off' }}</strong>
              }
              @if (o.maxDivergencePips !== undefined) {
                fixed bound <strong>{{ o.maxDivergencePips }} pips</strong>
              }
            }
          </li>
        }
      </ul>
    </app-md-reason-dialog>
  `,
  styles: [
    `
      table.grid .sub.problem {
        color: var(--loss);
      }
      h4.lead {
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      details ul {
        margin: var(--space-2) 0 0;
        padding-left: var(--space-5);
      }
    `,
  ],
})
export class MdSettingsPanelComponent {
  private readonly api = inject(MarketDataIntegrityApiService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly groups = GROUPS;
  protected readonly short = shortKey;
  protected readonly range = rangeLabel;
  protected readonly outcome = outcomeLabel;

  readonly canManage = computed(() =>
    this.auth.hasPermission(Permission.PlatformMarketdataIntegrityManage),
  );
  readonly settings = iamResource<MarketDataIntegritySettings | null>(
    () => this.api.settings(),
    null,
    'Could not load the integrity settings.',
  );

  /** Edited values by key (only keys a person touched). */
  readonly drafts = signal<Record<string, string>>({});
  readonly ovDrafts = signal<SymbolOverrideDraft[]>([]);
  readonly stale = signal(false);
  readonly reviewing = signal(false);
  readonly busy = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly outcomes = signal<IntegritySettingOutcome[] | null>(null);

  readonly plan = computed(() =>
    planSettings(this.settings.value()?.settings ?? [], this.drafts()),
  );
  /** The divergence cap after this save: a per-symbol bound may not exceed it. */
  readonly cap = computed(() => capAfter(this.plan().after));
  readonly ovPlan = computed(() =>
    planOverrides(this.settings.value()?.symbolOverrides ?? [], this.ovDrafts(), this.cap()),
  );
  readonly canLoosen = computed(() => this.auth.hasPermission(Permission.RiskLoosen));
  /** What the save loosens: setting names, then symbols ("EURUSD bound"). */
  readonly loosening = computed(() => [
    ...this.plan().loosening.map(shortKey),
    ...this.ovPlan().loosening.map((s) => `${s} bound`),
  ]);
  /** Break-glass for the loosening changes of this save. */
  readonly immediate = signal(false);
  /** How the last save was stopped by an access decision (refusal, step-up, approval). */
  readonly interruption = signal<{
    tone: 'bad' | 'warn' | 'info';
    title: string;
    text: string;
  } | null>(null);
  readonly changeCount = computed(() => this.plan().changes.length + this.ovPlan().changes.length);
  readonly anyDraft = computed(
    () => Object.keys(this.drafts()).length > 0 || this.ovDrafts().some((d) => d.isNew || d.clear),
  );
  readonly problems = computed(() => [
    ...Object.values(this.plan().fieldProblems),
    ...this.plan().crossProblems,
    ...this.ovPlan().problems,
    ...(this.loosening().length && !this.canLoosen()
      ? [
          `This save loosens risk guards (${this.loosening().join(', ')}): that needs risk.loosen, which you do not hold. Tighten instead, or ask someone who holds it.`,
        ]
      : []),
  ]);
  readonly outcomeSummary = computed(() => {
    const out = this.outcomes() ?? [];
    const n = (f: (o: IntegritySettingOutcome) => boolean) => out.filter(f).length;
    const queued = n((o) => o.outcome === 'QueuedForCoolingOff');
    const refused = n((o) => !o.applied && o.outcome !== 'Unchanged');
    return [
      `${n((o) => o.applied && o.outcome !== 'QueuedForCoolingOff')} applied`,
      queued ? `${queued} queued for cooling-off` : '',
      refused ? `${refused} refused` : '',
      `${n((o) => o.outcome === 'Unchanged')} unchanged`,
    ]
      .filter(Boolean)
      .join(' · ');
  });

  constructor() {
    this.settings.reload();
    // A (re)load replaces every edit with the engine's state.
    effect(() => {
      const v = this.settings.value();
      untracked(() => {
        this.drafts.set({});
        this.ovDrafts.set(overrideDrafts(v?.symbolOverrides ?? []));
        this.stale.set(false);
      });
    });
    this.realtime
      .on<LiveFallbackChangedEvent>('liveFallbackChanged')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        if (e?.kind !== 'settingsChanged' || this.busy()) return;
        if (this.changeCount() > 0 || this.anyDraft()) this.stale.set(true);
        else this.settings.reload();
      });
  }

  byGroup(group: string): IntegritySetting[] {
    return (this.settings.value()?.settings ?? []).filter((s) => s.group === group);
  }

  valueOf(s: IntegritySetting): string {
    return this.drafts()[s.key] ?? s.effective;
  }

  effectiveOf(key: string): string {
    return this.settings.value()?.settings.find((s) => s.key === key)?.effective || '(none)';
  }

  isChanged(s: IntegritySetting): boolean {
    return this.plan().changes.some((c) => c.key === s.key) || !!this.plan().fieldProblems[s.key];
  }

  /** The draft of `s` loosens a risk guard. */
  loosens(s: IntegritySetting): boolean {
    return this.plan().loosening.includes(s.key);
  }

  tightnessText(t: string | undefined): string {
    switch (t) {
      case 'LowerIsTighter':
        return 'raising it loosens';
      case 'HigherIsTighter':
        return 'lowering it loosens';
      case 'TrueIsTighter':
        return 'turning it off loosens';
      case 'FalseIsTighter':
        return 'turning it on loosens';
      default:
        return 'loosening it needs risk.loosen';
    }
  }

  fieldProblem(s: IntegritySetting): string | null {
    return this.plan().fieldProblems[s.key] ?? null;
  }

  setDraft(s: IntegritySetting, value: unknown): void {
    const text = value === null || value === undefined ? '' : String(value);
    this.drafts.update((d) => ({ ...d, [s.key]: text }));
  }

  patchOv(
    i: number,
    p: Partial<{ symbol: string; enabled: TriState; maxDivergence: string; clear: boolean }>,
  ): void {
    this.ovDrafts.update((list) => list.map((d, j) => (j === i ? { ...d, ...p } : d)));
  }

  addOv(): void {
    this.ovDrafts.update((list) => [
      ...list,
      { symbol: '', enabled: 'inherit', maxDivergence: '', clear: false, isNew: true },
    ]);
  }

  removeOv(i: number): void {
    this.ovDrafts.update((list) => list.filter((_, j) => j !== i));
  }

  discard(): void {
    this.drafts.set({});
    this.ovDrafts.set(overrideDrafts(this.settings.value()?.symbolOverrides ?? []));
  }

  reload(): void {
    this.settings.reload();
  }

  review(): void {
    if (this.changeCount() === 0 || this.problems().length) return;
    this.saveError.set(null);
    this.immediate.set(false);
    this.reviewing.set(true);
  }

  save(reason: string): void {
    if (this.busy() || this.changeCount() === 0 || this.problems().length) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.interruption.set(null);
    const loosening = this.loosening();
    this.api
      .saveSettings({
        reason,
        ...(loosening.length && this.immediate() ? { immediate: true } : {}),
        changes: this.plan().changes,
        symbolOverrides: this.ovPlan().changes,
      })
      .subscribe({
        next: (out) => {
          this.busy.set(false);
          this.reviewing.set(false);
          this.outcomes.set(out);
          const queued = out.some((o) => o.outcome === 'QueuedForCoolingOff');
          this.notify.success(
            queued
              ? 'Saved; a risk-loosening change is queued for cooling-off (see Last save).'
              : 'Settings saved: in effect within 30 s on every process.',
          );
          this.settings.reload();
        },
        error: (e) => {
          this.busy.set(false);
          const stop = saveInterruption(e);
          if (stop) {
            this.stopped(stop, loosening);
            return;
          }
          if (!reportable(e)) return;
          const env = envelopeOf<IntegritySettingOutcome[]>(e);
          const rows = env?.data;
          if (Array.isArray(rows) && rows.length) {
            // Partly applied: some keys were written. Show each key's outcome and the engine's state.
            this.reviewing.set(false);
            this.outcomes.set(rows);
            this.notify.error(env?.message ?? 'Some settings were not applied; see each key.');
            this.settings.reload();
            return;
          }
          this.saveError.set(errorText(e, 'The engine refused the settings.'));
        },
      });
  }

  /**
   * An access decision stopped the engine's key-by-key write: keys before the decided one are written, the rest are
   * not. Say which kind, in the engine's words, and reload so the table shows what the engine now holds.
   */
  private stopped(
    stop: { kind: 'refused' | 'step-up' | 'approval'; message: string | null },
    loosening: readonly string[],
  ): void {
    this.reviewing.set(false);
    const partial =
      'The engine writes key by key: the changes before it were applied, the ones after it were not — the table now shows what the engine holds.';
    const what = loosening.length ? `loosening ${loosening.join(', ')}` : 'a change in this save';
    if (stop.kind === 'approval') {
      this.interruption.set({
        tone: 'info',
        title: 'Sent for approval.',
        text: `${stop.message ?? `A second person must approve ${what}.`} ${partial} Save the rest again once it is approved.`,
      });
    } else if (stop.kind === 'step-up') {
      this.interruption.set({
        tone: 'warn',
        title: 'A fresh MFA sign-in is needed.',
        text: `${stop.message ?? `The engine asks for it before ${what}.`} The console has asked you to sign in again and offers to finish the save afterwards. ${partial}`,
      });
    } else {
      this.interruption.set({
        tone: 'bad',
        title: loosening.length ? 'Refused by the risk-loosening rule.' : 'Refused.',
        text: `${stop.message ?? `The engine refused ${what}.`} ${partial}`,
      });
    }
    this.settings.reload();
  }
}
