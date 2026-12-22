import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import {
  FINANCING_MODES,
  MAX_COST_SCENARIOS,
  SCENARIOS_PATH,
  WEEKDAYS,
  addCostScenario,
  costProblems,
  costScenarioProblems,
  docParses,
  parseOptionalNumber,
  readCostScenarios,
  readCosts,
  removeItem,
  setCommission,
  setCostField,
  setFinancing,
  setItemField,
  type CostModel,
} from '../../model/data-edits';

/**
 * W3 cost model of the labels (`evaluation.costs`): spread (constant or the recorded per-bar spread), slippage on
 * market fills, commission per lot in a currency (converted at the previous daily close — an unknown rate leaves the
 * row unlabelled, never a silent zero), financing per rollover held (engine swap, explicit, perp funding; triple day),
 * plus the evaluation cost scenarios replayed over stored scores (no refit). Any of these joins the TARGET stage hash.
 */
@Component({
  selector: 'app-rs-cost-model',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" aria-labelledby="rs-cm-title" data-testid="rs-cost-model">
      <h3 id="rs-cm-title">Cost model</h3>
      <p class="hint">
        Changing any cost re-labels the target (target stage): fits that read the labels are
        recomputed.
      </p>
      @if (!parses()) {
        <p class="banner banner--error" role="alert">
          The study document has a syntax error: fix it in the Study tab first.
        </p>
      }
      @if (error()) {
        <p class="banner banner--error" role="alert">{{ error() }}</p>
      }
      <div class="row">
        <label class="field"
          ><span>Spread (pips)</span>
          <input
            class="input num"
            type="number"
            min="0"
            step="0.1"
            [value]="c().spreadPips ?? ''"
            [readOnly]="locked()"
            placeholder="1 (default)"
            (change)="setScalar('spreadPips', num($any($event.target).value), 'Set the spread')"
            data-testid="rs-cm-spread"
          />
        </label>
        <label class="field"
          ><span>Spread source</span>
          <select
            class="input"
            [value]="c().spreadSource ?? ''"
            [disabled]="locked()"
            (change)="
              setScalar('spreadSource', $any($event.target).value || null, 'Set the spread source')
            "
          >
            <option value="">constant (default)</option>
            <option value="constant">constant</option>
            <option value="recorded">recorded (per bar)</option>
          </select>
        </label>
        <label class="field"
          ><span>Slippage (pips, market fills)</span>
          <input
            class="input num"
            type="number"
            min="0"
            max="1000"
            step="0.1"
            [value]="c().slippagePips ?? ''"
            [readOnly]="locked()"
            placeholder="not set (engine default)"
            (change)="setScalar('slippagePips', num($any($event.target).value), 'Set the slippage')"
            data-testid="rs-cm-slippage"
          />
        </label>
        <label class="field"
          ><span>Commission (pips, legacy)</span>
          <input
            class="input num"
            type="number"
            min="0"
            step="0.1"
            [value]="c().commissionPips ?? ''"
            [readOnly]="locked()"
            placeholder="not set"
            (change)="
              setScalar(
                'commissionPips',
                num($any($event.target).value),
                'Set the commission in pips'
              )
            "
          />
        </label>
      </div>

      <h4>Commission per lot</h4>
      <label class="field"
        ><span
          ><input
            type="checkbox"
            [checked]="!!c().commission"
            [disabled]="locked()"
            (change)="toggleCommission($any($event.target).checked)"
            data-testid="rs-cm-commission-on"
          />
          Charge a commission per lot round trip, converted from its currency</span
        ></label
      >
      @if (c().commission; as cm) {
        <div class="row">
          <label class="field"
            ><span>Per lot, round trip (in the currency)</span>
            <input
              class="input num"
              type="number"
              min="0"
              max="10000"
              step="0.01"
              [value]="cm.perLotRoundTrip ?? ''"
              [readOnly]="locked()"
              (change)="
                commission({
                  perLotRoundTrip: num($any($event.target).value),
                  currency: cm.currency,
                  contractSize: cm.contractSize,
                })
              "
            />
          </label>
          <label class="field"
            ><span>Currency (ISO code)</span>
            <input
              class="input num"
              maxlength="3"
              placeholder="e.g. USD"
              [value]="cm.currency"
              [readOnly]="locked()"
              (change)="
                commission({
                  perLotRoundTrip: cm.perLotRoundTrip,
                  currency: $any($event.target).value.trim().toUpperCase(),
                  contractSize: cm.contractSize,
                })
              "
            />
          </label>
          <label class="field"
            ><span>Contract size (units per lot, optional)</span>
            <input
              class="input num"
              type="number"
              min="0"
              [value]="cm.contractSize ?? ''"
              [readOnly]="locked()"
              (change)="
                commission({
                  perLotRoundTrip: cm.perLotRoundTrip,
                  currency: cm.currency,
                  contractSize: num($any($event.target).value),
                })
              "
            />
          </label>
        </div>
      }

      <h4>Financing</h4>
      <label class="field"
        ><span
          ><input
            type="checkbox"
            [checked]="!!c().financing"
            [disabled]="locked()"
            (change)="toggleFinancing($any($event.target).checked)"
            data-testid="rs-cm-financing-on"
          />
          Charge financing per rollover held</span
        ></label
      >
      @if (c().financing; as f) {
        <div class="row">
          <label class="field"
            ><span>Mode</span>
            <select
              class="input"
              [value]="f.mode"
              [disabled]="locked()"
              (change)="
                financing({
                  mode: $any($event.target).value,
                  longPipsPerNight: f.longPipsPerNight,
                  shortPipsPerNight: f.shortPipsPerNight,
                  tripleDay: f.tripleDay,
                })
              "
            >
              @for (m of financingModes; track m) {
                <option [value]="m" [selected]="f.mode === m">{{ modeText(m) }}</option>
              }
            </select>
          </label>
          @if (f.mode === 'explicit') {
            <label class="field"
              ><span>Long (pips / night)</span>
              <input
                class="input num"
                type="number"
                min="-1000"
                max="1000"
                step="0.01"
                [value]="f.longPipsPerNight ?? ''"
                [readOnly]="locked()"
                (change)="
                  financing({
                    mode: f.mode,
                    longPipsPerNight: num($any($event.target).value),
                    shortPipsPerNight: f.shortPipsPerNight,
                    tripleDay: f.tripleDay,
                  })
                "
              />
            </label>
            <label class="field"
              ><span>Short (pips / night)</span>
              <input
                class="input num"
                type="number"
                min="-1000"
                max="1000"
                step="0.01"
                [value]="f.shortPipsPerNight ?? ''"
                [readOnly]="locked()"
                (change)="
                  financing({
                    mode: f.mode,
                    longPipsPerNight: f.longPipsPerNight,
                    shortPipsPerNight: num($any($event.target).value),
                    tripleDay: f.tripleDay,
                  })
                "
              />
            </label>
          }
          <label class="field"
            ><span>Triple day</span>
            <select
              class="input"
              [value]="f.tripleDay ?? ''"
              [disabled]="locked()"
              (change)="
                financing({
                  mode: f.mode,
                  longPipsPerNight: f.longPipsPerNight,
                  shortPipsPerNight: f.shortPipsPerNight,
                  tripleDay: $any($event.target).value || null,
                })
              "
            >
              <option value="">engine calendar</option>
              @for (d of weekdays; track d) {
                <option [value]="d" [selected]="f.tripleDay === d">{{ d }}</option>
              }
            </select>
          </label>
        </div>
      }
      @if (problems().length) {
        <ul class="problems">
          @for (p of problems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }

      <h4>
        Cost scenarios
        <span class="muted small">({{ scenarios().length }}/{{ maxScenarios }})</span>
      </h4>
      <p class="hint">
        Evaluation only: each run replays its stored scores with these costs on the same bars — no
        refit, no new fits.
      </p>
      @if (scenarios().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Cost scenarios table">
          <table class="tbl">
            <caption class="sr-only">
              Cost scenarios of the study
            </caption>
            <thead>
              <tr>
                <th scope="col">Id</th>
                <th scope="col" class="num">Spread (pips)</th>
                <th scope="col" class="num">Slippage (pips)</th>
                <th scope="col" class="num">Commission (pips)</th>
                <th scope="col" class="num">Financing (× multiplier)</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (s of scenarios(); track $index; let i = $index) {
                <tr>
                  <td>
                    <input
                      class="input"
                      [value]="s.id"
                      [readOnly]="locked()"
                      [attr.aria-label]="'Scenario ' + (i + 1) + ' id'"
                      (change)="setScenario(i, 'id', $any($event.target).value.trim())"
                    />
                  </td>
                  @for (k of scenarioKeys; track k) {
                    <td>
                      <input
                        class="input num"
                        type="number"
                        min="0"
                        step="0.1"
                        [value]="$any(s)[k] ?? ''"
                        [readOnly]="locked()"
                        placeholder="unchanged"
                        [attr.aria-label]="'Scenario ' + (s.id || i + 1) + ' ' + k"
                        (change)="setScenario(i, k, num($any($event.target).value))"
                      />
                    </td>
                  }
                  <td>
                    @if (!locked()) {
                      <button
                        type="button"
                        class="btn btn-sm"
                        (click)="removeScenario(i)"
                        [attr.aria-label]="'Remove scenario ' + s.id"
                      >
                        Remove
                      </button>
                    }
                  </td>
                </tr>
                @if (scenarioProblems()[i]?.length) {
                  <tr>
                    <td colspan="6">
                      <ul class="problems">
                        @for (p of scenarioProblems()[i]; track p) {
                          <li>{{ p }}</li>
                        }
                      </ul>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="small muted" role="status">No cost scenario declared.</p>
      }
      @if (!locked()) {
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="scenarios().length >= maxScenarios"
          (click)="addScenario()"
          data-testid="rs-cm-add-scenario"
        >
          Add a scenario
        </button>
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class CostModelComponent {
  readonly studyJson = input('');
  readonly readOnly = input(true);
  readonly edit = output<VisualEdit>();

  readonly financingModes = FINANCING_MODES;
  readonly weekdays = WEEKDAYS;
  readonly maxScenarios = MAX_COST_SCENARIOS;
  readonly scenarioKeys = [
    'spreadPips',
    'slippagePips',
    'commissionPips',
    'financingMultiplier',
  ] as const;
  readonly num = parseOptionalNumber;
  readonly error = signal<string | null>(null);
  readonly parses = computed(() => docParses(this.studyJson()));
  readonly locked = computed(() => this.readOnly() || !this.parses());
  readonly c = computed(() => readCosts(this.studyJson()));
  readonly problems = computed(() => costProblems(this.c()));
  readonly scenarios = computed(() => readCostScenarios(this.studyJson()));
  readonly scenarioProblems = computed(() => costScenarioProblems(this.scenarios()));

  modeText(m: string): string {
    return m === 'engineSwap'
      ? 'engine swap (frozen broker swap)'
      : m === 'explicit'
        ? 'explicit pips per night'
        : 'perp funding';
  }

  private apply(fn: (t: string) => string, label: string): void {
    if (this.locked()) return;
    try {
      const next = fn(this.studyJson());
      this.error.set(null);
      if (next !== this.studyJson()) this.edit.emit({ text: next, label });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'The edit could not be applied.');
    }
  }

  setScalar(
    key: 'slippagePips' | 'spreadSource' | 'spreadPips' | 'commissionPips',
    v: number | string | null,
    label: string,
  ): void {
    this.apply((t) => setCostField(t, key, v), label);
  }

  toggleCommission(on: boolean): void {
    this.apply(
      (t) =>
        setCommission(t, on ? { perLotRoundTrip: 7, currency: 'USD', contractSize: null } : null),
      on ? 'Add a commission per lot' : 'Remove the commission per lot',
    );
  }

  commission(c: NonNullable<CostModel['commission']>): void {
    this.apply((t) => setCommission(t, c), 'Edit the commission per lot');
  }

  toggleFinancing(on: boolean): void {
    this.apply(
      (t) =>
        setFinancing(
          t,
          on
            ? {
                mode: 'engineSwap',
                longPipsPerNight: null,
                shortPipsPerNight: null,
                tripleDay: null,
              }
            : null,
        ),
      on ? 'Charge financing' : 'Remove financing',
    );
  }

  financing(f: NonNullable<CostModel['financing']>): void {
    this.apply((t) => setFinancing(t, f), 'Edit financing');
  }

  addScenario(): void {
    this.apply((t) => addCostScenario(t), 'Add a cost scenario');
  }

  setScenario(i: number, key: string, v: unknown): void {
    this.apply((t) => setItemField(t, SCENARIOS_PATH, i, key, v), 'Edit a cost scenario');
  }

  removeScenario(i: number): void {
    this.apply((t) => removeItem(t, SCENARIOS_PATH, i), 'Remove a cost scenario');
  }
}
