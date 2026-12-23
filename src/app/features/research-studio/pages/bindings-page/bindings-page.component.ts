import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  type RkCrumb,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { BindingDetailComponent } from '../../components/binding-detail/binding-detail.component';
import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import {
  USAGES,
  USAGE_MEANING,
  bindingFormProblems,
  parseOutputs,
  positiveInt,
  type BindingFormInput,
  writeErrorResult,
  writeResult,
} from '../../model/binding-logic';
import {
  bindingMatches,
  bindingUtc,
  bindingsSummary,
  replicaCount,
  revisionState,
  scopeOf,
  stagedText,
  usageState,
} from '../../model/binding-view';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { BindingWatchService } from '../../services/binding-watch.service';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type { AliasCheck, BindingRevision, ResearchBinding } from '../../types/deploy.types';

const EMPTY_FORM: BindingFormInput = {
  alias: '',
  scope: '',
  strategyId: '',
  trialId: '',
  symbol: '',
  usage: 'Optional',
  outputs: '',
  decisionThreshold: '',
  description: '',
};

/** The strategy filter applies this long after the last keystroke (no Enter needed). */
const FILTER_DEBOUNCE_MS = 450;

/**
 * `/research-studio/bindings` (W6, `studio.read`): the organisation's versioned model bindings — what a strategy reads
 * with `lascodia.ml.predict("binding:<alias>")`. Research kit layout (console redesign 2026-12-22): page shell with the
 * list's key figures (one as-of), a dense master table whose row opens the binding detail BESIDE it at ≥ 1180 px (the
 * table narrows to alias + Paper + Live) and as the whole page below 1180 px; the alias preflight opens on demand.
 * Create (`studio.bind`), the detail's qualify / rollback (`studio.release`). Nothing here activates a strategy.
 */
@Component({
  selector: 'app-bindings-page',
  providers: [BindingWatchService],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PanelStateComponent,
    BindingDetailComponent,
  ],
  styleUrl: '../../components/deploy-shared/deploy.styles.scss',
  styles: [
    `
      :host {
        display: block;
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 10px;
        min-width: 0;
      }
      .toolbar .field {
        min-width: 0;
      }
      .toolbar .input {
        height: 28px;
        padding: 2px 8px;
      }
      .toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        white-space: nowrap;
      }
      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        align-items: start;
        min-width: 0;
      }
      .detail-col {
        min-width: 0;
      }
      .back {
        display: none;
      }
      @media (min-width: 1180px) {
        .layout.with-detail {
          grid-template-columns: minmax(300px, 360px) minmax(0, 1fr);
        }
        .layout.with-detail .wide-only {
          display: none;
        }
      }
      @media (max-width: 1179.98px) {
        .layout.with-detail .master {
          display: none;
        }
        .back {
          display: inline-flex;
          margin-bottom: 8px;
        }
      }
      .alias {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .alias .link {
        font-family: var(--font-mono);
        font-size: 12px;
        text-align: left;
        overflow-wrap: anywhere;
      }
      .sub {
        font-size: 11.5px;
        color: var(--text-secondary);
        font-weight: 400;
        overflow-wrap: anywhere;
      }
      .cellstack {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
      }
      .tblnote {
        margin: 0;
        padding: 6px 14px;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .stale {
        margin: 0;
        padding: 6px 10px;
        border-left: 3px solid var(--rk-tone-warn, var(--warning));
        background: color-mix(in srgb, var(--rk-tone-warn, var(--warning)) 10%, transparent);
        border-radius: 6px;
        font-size: 12.5px;
      }
      .why {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .formgrid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
        gap: 8px 12px;
      }
      .echo {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Research Studio · Model bindings"
      title="Model bindings"
      [trail]="trail"
      lede='What strategies read through lascodia.ml.predict("binding:<alias>"): research releases qualified through shadow and paper gates, switched only when every replica has loaded them. A binding never activates a strategy.'
      [kpis]="kpis()"
      kpiLabel="Bindings at a glance"
      [asOf]="readAt()"
      [source]="'read from the bindings list' + (includeArchived() ? ', archived included' : '')"
      testId="rs-bindings-shell"
    >
      <ng-container rkActions>
        <app-refresh-button
          variant="outline"
          [refreshing]="listState().status === 'loading' || refreshing()"
          (refresh)="load(bindings().length > 0)"
        />
        <button
          type="button"
          class="btn btn-sm"
          [attr.aria-expanded]="aliasOpen()"
          (click)="aliasOpen.set(!aliasOpen())"
          data-testid="rs-alias-open"
        >
          Check a script's aliases…
        </button>
        @if (canBind()) {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            (click)="toggleCreate()"
            [attr.aria-expanded]="createOpen()"
            data-testid="rs-binding-new"
          >
            New binding…
          </button>
        } @else {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled
            aria-describedby="rs-bl-nobind"
            data-testid="rs-binding-new-locked"
          >
            New binding…
          </button>
          <span class="why" id="rs-bl-nobind">Needs <code>studio.bind</code> to create.</span>
        }
      </ng-container>

      <div rkNotice class="toolbar">
        <rk-chip
          kind="fact"
          key="updates"
          size="sm"
          [label]="
            watch.mode() === 'live'
              ? 'live: switches and replica reports update this list'
              : 'polling: live updates unavailable'
          "
          data-testid="rs-bindings-watch"
        />
      </div>
      @if (staleError(); as se) {
        <p rkNotice class="stale" role="status" data-testid="rs-bindings-stale">
          Could not refresh: {{ se }} The rows below are from the last successful read.
        </p>
      }
      @if (notice(); as n) {
        <p rkNotice class="banner banner--ok" role="status">{{ n }}</p>
      }

      @if (createOpen() && canBind()) {
        <rk-section
          title="New binding"
          hint="The trial fixes the CONTRACT every later revision must match: symbol, timeframe and target. A binding has no model until a release qualifies into it."
          testId="rs-binding-new-section"
        >
          <form
            (submit)="$event.preventDefault(); create()"
            aria-label="New binding"
            data-testid="rs-binding-form"
          >
            <div class="formgrid">
              <label class="field">
                Alias
                <input
                  class="input"
                  required
                  maxlength="64"
                  [ngModel]="form().alias"
                  name="alias"
                  (ngModelChange)="patch({ alias: $event })"
                  placeholder="eurusd-trend"
                  data-testid="rs-binding-alias"
                />
              </label>
              <label class="field">
                Scope
                <select
                  class="input"
                  [ngModel]="form().scope"
                  data-testid="rs-binding-scope"
                  name="scope"
                  (ngModelChange)="patch({ scope: $event })"
                >
                  <option value="" disabled>— choose a scope —</option>
                  <option value="strategy">
                    One strategy (narrowest; wins over the organisation's)
                  </option>
                  <option value="org">Organisation (every strategy calling the alias)</option>
                </select>
              </label>
              @if (form().scope === 'strategy') {
                <label class="field">
                  Strategy id
                  <input
                    class="input"
                    inputmode="numeric"
                    list="rs-bl-strategies"
                    [ngModel]="form().strategyId"
                    name="strategyId"
                    (ngModelChange)="patch({ strategyId: $event })"
                  />
                </label>
              }
              <label class="field">
                Trial id
                <input
                  class="input"
                  inputmode="numeric"
                  required
                  list="rs-bl-trials"
                  [ngModel]="form().trialId"
                  name="trialId"
                  (ngModelChange)="patch({ trialId: $event })"
                  data-testid="rs-binding-trial"
                />
              </label>
              <label class="field">
                Symbol (pooled studies)
                <input
                  class="input"
                  maxlength="20"
                  [ngModel]="form().symbol"
                  name="symbol"
                  (ngModelChange)="patch({ symbol: $event })"
                  placeholder="primary"
                />
              </label>
              <label class="field">
                Decision threshold (p, 0–1)
                <input
                  class="input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  [ngModel]="form().decisionThreshold"
                  name="threshold"
                  (ngModelChange)="patch({ decisionThreshold: text($event) })"
                  placeholder="the trial's"
                />
              </label>
            </div>
            <p class="echo" data-testid="rs-binding-trial-echo">
              @if (positive(form().trialId)) {
                Trial #{{ form().trialId
                }}{{ trialFromLink() ? ' (prefilled from the Deploy tab)' : '' }}
                fixes this binding's market and target for good.
                @if (strategyLink(); as sl) {
                  Scope: <a [routerLink]="sl">strategy #{{ form().strategyId }}</a
                  >.
                }
              } @else {
                A trial's id is shown on its study's Runs &amp; results and Deploy tabs; the Deploy
                tab opens this form prefilled.
              }
            </p>
            <datalist id="rs-bl-trials">
              @for (t of knownTrials(); track t) {
                <option [value]="t"></option>
              }
            </datalist>
            <fieldset class="mt">
              <legend class="small">Usage</legend>
              @for (u of usages; track u) {
                <label class="row small">
                  <input
                    type="radio"
                    name="usage"
                    [value]="u"
                    [checked]="form().usage === u"
                    (change)="patch({ usage: u })"
                    [attr.data-testid]="'rs-binding-usage-' + u"
                  />
                  <strong>{{ u }}</strong> — {{ meaning[u] }}
                </label>
              }
            </fieldset>
            <div class="formgrid mt">
              <label class="field">
                Outputs (optional; one per line: name = probability | raw)
                <textarea
                  class="input mono"
                  rows="2"
                  [ngModel]="form().outputs"
                  name="outputs"
                  (ngModelChange)="patch({ outputs: $event })"
                  placeholder="edge = probability"
                ></textarea>
              </label>
              <label class="field">
                Description
                <input
                  class="input"
                  maxlength="2000"
                  [ngModel]="form().description"
                  name="description"
                  (ngModelChange)="patch({ description: $event })"
                />
              </label>
            </div>
            @if (touched()) {
              @for (p of problems(); track p) {
                <p class="banner banner--error" role="alert">{{ p }}</p>
              }
            }
            @if (createError()) {
              <p class="banner banner--error" role="alert" data-testid="rs-binding-create-error">
                {{ createError() }}
              </p>
            }
            <div class="row mt">
              <button
                type="submit"
                class="btn btn-sm btn-primary"
                [disabled]="creating()"
                data-testid="rs-binding-create"
              >
                {{ creating() ? 'Creating…' : 'Create binding' }}
              </button>
              <button type="button" class="btn btn-sm" (click)="createOpen.set(false)">
                Cancel
              </button>
            </div>
          </form>
        </rk-section>
      }

      @if (aliasOpen()) {
        <rk-section
          title="Check a script's model aliases"
          hint="The engine's preflight of a Pine source: indirect names, conflicting required, unknown outputs and more than 8 aliases are refused; each alias is resolved (binding, trial, study) with the evidence identity key a backtest would carry."
          testId="rs-alias-section"
        >
          <button rkToolbar type="button" class="btn btn-sm" (click)="aliasOpen.set(false)">
            Close
          </button>
          <label class="field">
            Pine source
            <textarea
              class="input mono"
              rows="6"
              [ngModel]="aliasSource()"
              (ngModelChange)="aliasSource.set($event)"
              data-testid="rs-alias-source"
            ></textarea>
          </label>
          <div class="toolbar mt">
            <label class="field"
              >Symbol
              <input
                class="input"
                maxlength="20"
                [ngModel]="aliasSymbol()"
                (ngModelChange)="aliasSymbol.set($event)"
            /></label>
            <label class="field">
              Timeframe
              <select
                class="input"
                [ngModel]="aliasTimeframe()"
                (ngModelChange)="aliasTimeframe.set($event)"
              >
                @for (t of timeframes; track t) {
                  <option [value]="t">{{ t }}</option>
                }
              </select>
            </label>
            <label class="field"
              >Strategy id (optional)
              <input
                class="input"
                inputmode="numeric"
                list="rs-bl-strategies"
                [ngModel]="aliasStrategy()"
                (ngModelChange)="aliasStrategy.set($event)"
            /></label>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="
                !aliasSource().trim() || !aliasSymbol().trim() || aliasState().status === 'loading'
              "
              (click)="checkAliases()"
              data-testid="rs-alias-check"
            >
              Check
            </button>
          </div>
          <app-rs-panel-state
            [state]="aliasState()"
            emptyText="No answer."
            (retry)="checkAliases()"
          />
          @if (aliasState().data; as ac) {
            <p
              [class]="'banner ' + (ac.valid ? 'banner--ok' : 'banner--error')"
              role="status"
              data-testid="rs-alias-result"
            >
              {{ ac.valid ? 'Valid: every alias resolves.' : 'Not valid.' }}
              @if (ac.identityKey) {
                Evidence identity <code>{{ ac.identityKey }}</code>.
              }
            </p>
            @if (ac.problems.length) {
              <ul class="list">
                @for (p of ac.problems; track $index) {
                  <li>{{ p }}</li>
                }
              </ul>
            }
            @if (ac.aliases.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Resolved aliases table"
              >
                <table class="rk-table">
                  <caption class="sr-only">
                    Resolved aliases
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Alias</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Resolved</th>
                      <th scope="col">Required</th>
                      <th scope="col">Outputs</th>
                      <th scope="col" class="num">Scored bars</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of ac.aliases; track a.alias) {
                      <tr>
                        <th scope="row">
                          @if (bindingFor(a.alias); as hit) {
                            <button type="button" class="link mono" (click)="select(hit.id)">
                              {{ a.alias }}
                            </button>
                          } @else {
                            <code>{{ a.alias }}</code>
                          }
                        </th>
                        <td>{{ a.kind }}</td>
                        <td>
                          <rk-chip
                            size="sm"
                            [tone]="a.resolved ? 'ok' : 'bad'"
                            [label]="a.resolved ? 'yes' : 'no'"
                          />
                        </td>
                        <td>{{ a.required ? 'yes' : 'no' }}</td>
                        <td>{{ a.outputs.join(', ') || '—' }}</td>
                        <td class="num">{{ fmt(a.scoredBars) }}</td>
                        <td class="small">{{ a.refusal ?? a.description ?? '' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (ac.identityComponents.length) {
              <details>
                <summary>Identity components ({{ ac.identityComponents.length }})</summary>
                <ul class="list">
                  @for (c of ac.identityComponents; track $index) {
                    <li class="mono">{{ c }}</li>
                  }
                </ul>
              </details>
            }
          }
        </rk-section>
      }

      <div class="layout" [class.with-detail]="selectedId() !== null">
        <div class="master">
          <rk-section
            title="Bindings"
            [count]="visible().length"
            countNoun="bindings"
            [hint]="
              selectedId() !== null
                ? null
                : 'One row per binding. Open a row for what each phase serves, its history, model health and decision records.'
            "
            [flush]="true"
            testId="rs-bindings-section"
          >
            <div rkToolbar class="toolbar">
              <label class="field">
                <span class="sr-only">Search bindings</span>
                <input
                  class="input"
                  type="search"
                  placeholder="Alias, market, target…"
                  [ngModel]="search()"
                  (ngModelChange)="search.set($event)"
                  aria-label="Search bindings by alias, market or target"
                  data-testid="rs-bindings-search"
                />
              </label>
              <label class="field">
                <span class="sr-only">Strategy id</span>
                <input
                  class="input"
                  inputmode="numeric"
                  style="width: 9em"
                  placeholder="Strategy id"
                  aria-label="Strategy id filter"
                  list="rs-bl-strategies"
                  [ngModel]="strategyFilter()"
                  (ngModelChange)="onStrategyFilter($event)"
                  (keydown.enter)="load()"
                  data-testid="rs-bindings-strategy"
                />
              </label>
              <label class="field">
                <span class="sr-only">Usage</span>
                <select
                  class="input"
                  aria-label="Usage filter"
                  [ngModel]="usageFilter()"
                  (ngModelChange)="usageFilter.set($event)"
                  data-testid="rs-bindings-usage"
                >
                  <option value="">Any usage</option>
                  @for (u of usages; track u) {
                    <option [value]="u">{{ u }}</option>
                  }
                </select>
              </label>
              <label class="toggle"
                ><input
                  type="checkbox"
                  [checked]="includeArchived()"
                  (change)="includeArchived.set($any($event.target).checked); load()"
                />
                Include archived</label
              >
            </div>
            @if (strategyFilter().trim() && bindings().length) {
              <p class="tblnote" data-testid="rs-bindings-strategy-note">
                Strategy #{{ strategyFilter().trim() }}'s own bindings and the organisation's; an
                organisation binding its own binding of the same alias overrides is marked.
              </p>
            }
            <datalist id="rs-bl-strategies">
              @for (s of knownStrategies(); track s) {
                <option [value]="s"></option>
              }
            </datalist>

            <app-rs-panel-state
              [state]="listState()"
              emptyText="No model binding yet. A binding is created from a releasable trial in a study's Deploy tab, or here with studio.bind."
              (retry)="load()"
            />
            @if (bindings().length) {
              @if (!visible().length) {
                <p class="tblnote" data-testid="rs-bindings-nomatch">
                  No binding matches the search or usage filter ({{ bindings().length }} read).
                </p>
              } @else {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Model bindings table (scrolls sideways)"
                >
                  <table class="rk-table" data-testid="rs-bindings-table">
                    <caption class="sr-only">
                      Model bindings
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Binding</th>
                        <th scope="col" class="wide-only">Scope</th>
                        <th scope="col" class="wide-only">Market</th>
                        <th scope="col" class="wide-only">Usage</th>
                        <th scope="col" class="wide-only num">Threshold (p)</th>
                        <th scope="col">Paper</th>
                        <th scope="col">Live</th>
                        <th scope="col" class="wide-only">Staged</th>
                        <th scope="col" class="wide-only">Replicas</th>
                        <th scope="col" class="wide-only">Created (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (b of visible(); track b.id) {
                        @let scope = scopeOf(b);
                        <tr
                          class="rk-row-link"
                          [class.rk-row-active]="selectedId() === b.id"
                          (click)="select(b.id)"
                        >
                          <th scope="row">
                            <div class="alias">
                              <button
                                type="button"
                                class="link"
                                (click)="$event.stopPropagation(); select(b.id)"
                                [attr.aria-current]="selectedId() === b.id ? 'true' : null"
                                [attr.data-testid]="'rs-binding-open-' + b.id"
                              >
                                binding:{{ b.alias }}
                              </button>
                              @if (b.isArchived) {
                                <rk-chip size="sm" tone="neutral" label="Archived" />
                              }
                              @if (b.description) {
                                <span class="sub">{{ b.description }}</span>
                              }
                              <span class="sub mono" [title]="'Target key ' + b.targetKey">{{
                                b.targetKey
                              }}</span>
                              @if (b.studyId) {
                                <a
                                  class="sub"
                                  [routerLink]="['/research-studio', b.studyId]"
                                  (click)="$event.stopPropagation()"
                                  [attr.data-testid]="'rs-binding-study-' + b.id"
                                  >serves study #{{ b.studyId }}</a
                                >
                              }
                            </div>
                          </th>
                          <td class="wide-only">
                            @if (scope.route) {
                              <a
                                [routerLink]="scope.route"
                                (click)="$event.stopPropagation()"
                                [attr.data-testid]="'rs-binding-strategy-' + b.id"
                                >{{ scope.label }}</a
                              >
                            } @else {
                              {{ scope.label }}
                            }
                            @if (b.readByStrategy === false) {
                              <span
                                class="sub muted"
                                [attr.data-testid]="'rs-binding-overridden-' + b.id"
                                >overridden: the strategy has its own binding:{{ b.alias }}</span
                              >
                            }
                          </td>
                          <td class="wide-only">{{ b.symbol }} {{ b.timeframe }}</td>
                          <td class="wide-only">
                            <rk-chip size="sm" [state]="usage(b.usage)" />
                          </td>
                          <td class="wide-only num">≥ {{ fmt(b.decisionThreshold) }}</td>
                          <td>
                            <div class="cellstack">
                              <rk-chip size="sm" [state]="phaseChip(b.activePaper, b, 'Paper')" />
                              @if (b.activePaper; as r) {
                                <span class="sub"
                                  >since {{ day(r.effectiveFromUtc) }} · release #{{
                                    r.releaseId
                                  }}</span
                                >
                              }
                            </div>
                          </td>
                          <td>
                            <div class="cellstack">
                              <rk-chip size="sm" [state]="phaseChip(b.activeLive, b, 'Live')" />
                              @if (b.activeLive; as r) {
                                <span class="sub"
                                  >since {{ day(r.effectiveFromUtc) }} · release #{{
                                    r.releaseId
                                  }}</span
                                >
                              }
                            </div>
                          </td>
                          <td class="wide-only">
                            @if (staged(b); as st) {
                              <rk-chip size="sm" tone="info" [label]="st" />
                            } @else {
                              <span class="sub">none</span>
                            }
                          </td>
                          <td class="wide-only">{{ replicas(b) ?? 'none reported' }}</td>
                          <td class="wide-only small">
                            {{ b.createdBy }} · {{ day(b.createdAtUtc) }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (visible().length < bindings().length) {
                  <p class="tblnote">
                    {{ visible().length }} of {{ bindings().length }} shown (search / usage filter).
                  </p>
                }
              }
            }
          </rk-section>
        </div>

        @if (selectedId(); as id) {
          <div class="detail-col">
            <button type="button" class="btn btn-sm back" (click)="select(null)">
              ← All bindings
            </button>
            <app-rs-binding-detail
              [bindingId]="id"
              (closed)="select(null)"
              (changed)="load(true)"
            />
          </div>
        }
      </div>
    </rk-page-shell>
  `,
})
export class BindingsPageComponent implements OnInit {
  private readonly api = inject(StudioDeployApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** W11c: binding-revision / replica-report pushes tickle a quiet list re-read (the Staged column). */
  readonly watch = inject(BindingWatchService);

  readonly usages = USAGES;
  readonly meaning = USAGE_MEANING;
  readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
  readonly trail: RkCrumb[] = [
    { label: 'Research Studio', route: '/research-studio' },
    { label: 'Model bindings' },
  ];
  readonly scopeOf = scopeOf;
  readonly usage = usageState;
  readonly staged = stagedText;
  readonly replicas = replicaCount;
  readonly fmt = (v: number | null | undefined) => num(v);
  readonly day = (v: string | null | undefined) => bindingUtc(v, false);
  readonly positive = positiveInt;

  readonly listState = signal<PanelState<ResearchBinding[]>>(IDLE);
  readonly bindings = computed(() => this.listState().data ?? []);
  readonly readAt = signal<string | undefined>(undefined);
  readonly refreshing = signal(false);
  /** A quiet re-read failed: the last rows stay, this says why. */
  readonly staleError = signal<string | null>(null);
  readonly includeArchived = signal(false);
  readonly strategyFilter = signal('');
  readonly search = signal('');
  readonly usageFilter = signal('');
  readonly selectedId = signal<number | null>(null);
  readonly notice = signal<string | null>(null);

  readonly visible = computed(() =>
    this.bindings().filter(
      (b) =>
        bindingMatches(b, this.search()) && (!this.usageFilter() || b.usage === this.usageFilter()),
    ),
  );
  readonly summary = computed(() => bindingsSummary(this.bindings()));
  readonly kpis = computed<RkKpi[]>(() => {
    if (this.listState().status !== 'ready' && !this.bindings().length) return [];
    const s = this.summary();
    const active = s.total - s.archived;
    return [
      {
        label: 'Bindings',
        value: s.total,
        caption: this.includeArchived() ? `${s.archived} archived` : 'archived not included',
        testId: 'rs-bl-kpi-total',
      },
      {
        label: 'Effective on Live',
        value: s.live,
        caption: `of ${active} active`,
        testId: 'rs-bl-kpi-live',
      },
      {
        label: 'Effective on Paper',
        value: s.paper,
        caption: `of ${active} active`,
        testId: 'rs-bl-kpi-paper',
      },
      {
        label: 'Staged now',
        value: s.staged,
        caption: s.earliestDeadline
          ? `earliest deadline ${bindingUtc(s.earliestDeadline)}`
          : 'revisions waiting for replicas',
        tone: s.staged ? 'info' : undefined,
        testId: 'rs-bl-kpi-staged',
      },
      {
        label: 'Required, nothing on Live',
        value: s.requiredWithoutLive,
        caption: 'live reads abstain; no new entries',
        tone: s.requiredWithoutLive ? 'bad' : undefined,
        testId: 'rs-bl-kpi-required',
      },
      {
        label: 'Replicas not loaded',
        value: s.replicasReported ? s.replicasNotLoaded : null,
        caption: s.replicasReported ? `of ${s.replicasReported} reported` : 'no replica reported',
        tone: s.replicasNotLoaded ? 'warn' : undefined,
        testId: 'rs-bl-kpi-replicas',
      },
    ];
  });
  /** Ids the rows carry, offered in the id fields (typed ids stay possible). */
  readonly knownStrategies = computed(() =>
    [...new Set(this.bindings().flatMap((b) => (b.strategyId ? [b.strategyId] : [])))].sort(
      (a, b) => a - b,
    ),
  );
  readonly knownTrials = computed(() =>
    [...new Set(this.bindings().flatMap((b) => b.revisions.map((r) => r.trialId)))].sort(
      (a, b) => b - a,
    ),
  );

  readonly canBind = computed(() => this.auth.hasPermission('studio.bind'));
  readonly createOpen = signal(false);
  readonly aliasOpen = signal(false);
  readonly trialFromLink = signal(false);
  readonly form = signal<BindingFormInput>({ ...EMPTY_FORM });
  readonly touched = signal(false);
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  readonly problems = computed(() => bindingFormProblems(this.form()));
  readonly strategyLink = computed(() => {
    const f = this.form();
    return f.scope === 'strategy' && positiveInt(f.strategyId)
      ? `/strategies/${Number(f.strategyId)}`
      : null;
  });

  readonly aliasSource = signal('');
  readonly aliasSymbol = signal('');
  readonly aliasTimeframe = signal('H1');
  readonly aliasStrategy = signal('');
  readonly aliasState = signal<PanelState<AliasCheck>>(IDLE);

  private filterTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.filterTimer) clearTimeout(this.filterTimer);
    });
  }

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const b = Number(q.get('binding'));
    if (positiveInt(b)) this.selectedId.set(b);
    const strategy = q.get('strategy');
    if (positiveInt(strategy)) this.strategyFilter.set(String(Number(strategy)));
    if (q.get('new') === '1' && this.canBind()) {
      this.openCreate();
      const trial = q.get('trial');
      if (trial) {
        this.patch({ trialId: trial });
        this.trialFromLink.set(true);
      }
    }
    this.load();
    this.watch.start({
      accept: () => true,
      onTickle: () => this.load(true),
      needsSafetyPoll: () =>
        this.bindings().some((x) => x.revisions.some((r) => r.status === 'Staged')),
    });
  }

  /** The strategy filter applies after a pause in typing (and at once on Enter). */
  onStrategyFilter(v: string): void {
    this.strategyFilter.set(v);
    if (this.filterTimer) clearTimeout(this.filterTimer);
    this.filterTimer = setTimeout(() => {
      this.filterTimer = null;
      const t = this.strategyFilter().trim();
      if (!t || positiveInt(t)) this.load();
    }, FILTER_DEBOUNCE_MS);
  }

  load(quiet = false): void {
    if (this.filterTimer) {
      clearTimeout(this.filterTimer);
      this.filterTimer = null;
    }
    if (!quiet) this.listState.set(LOADING);
    else this.refreshing.set(true);
    const sid = this.strategyFilter().trim();
    this.api
      .bindings({
        includeArchived: this.includeArchived(),
        strategyId: positiveInt(sid) ? Number(sid) : null,
      })
      .subscribe({
        next: (r) => {
          this.refreshing.set(false);
          const s = envelopeState(r, 'The bindings could not be read.');
          // A quiet (tickle / refresh) read that fails keeps the last answer and says so.
          if (quiet && s.status !== 'ready' && s.status !== 'empty') {
            this.staleError.set(s.message ?? 'The bindings could not be read.');
            return;
          }
          this.staleError.set(null);
          this.listState.set(s);
          this.readAt.set(new Date().toISOString());
          this.watch.schedule();
        },
        error: (e: unknown) => {
          this.refreshing.set(false);
          const s = failureState<ResearchBinding[]>(e, 'The bindings could not be read.');
          if (quiet) this.staleError.set(s.message ?? 'The bindings could not be read.');
          else this.listState.set(s);
        },
      });
  }

  select(id: number | null): void {
    this.selectedId.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { binding: id },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** The binding a resolved alias names (`binding:<alias>`), when it is in the list. */
  bindingFor(alias: string): ResearchBinding | null {
    const bare = alias.replace(/^binding:/, '');
    return this.bindings().find((b) => b.alias === bare) ?? null;
  }

  phaseChip(r: BindingRevision | null, b: ResearchBinding, phase: 'Paper' | 'Live'): RkState {
    if (r) return { ...revisionState('Active'), label: `Active rev ${r.revisionNumber}` };
    const st = b.revisions.find((x) => x.status === 'Staged' && x.phase === phase);
    if (st) return { tone: 'info', label: `Staged rev ${st.revisionNumber}` };
    return b.usage === 'Required' && !b.isArchived
      ? { tone: 'bad', label: 'Nothing effective', hint: 'Required: reads abstain.' }
      : { tone: 'neutral', label: 'Nothing effective' };
  }

  toggleCreate(): void {
    if (this.createOpen()) this.createOpen.set(false);
    else this.openCreate();
  }

  /**
   * Opens the form at the narrowest sensible scope: one strategy when a strategy is in context (the list's strategy
   * filter, or `?strategy=` on the link that opened the page); otherwise no scope, and the person chooses.
   */
  openCreate(): void {
    const f = this.form();
    const sid = this.strategyFilter().trim();
    if (!f.scope && positiveInt(sid))
      this.patch({ scope: 'strategy', strategyId: String(Number(sid)) });
    this.createOpen.set(true);
  }

  patch(p: Partial<BindingFormInput>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  create(): void {
    this.touched.set(true);
    this.createError.set(null);
    if (this.problems().length) return;
    const f = this.form();
    this.creating.set(true);
    const outputs = parseOutputs(f.outputs).outputs;
    this.api
      .createBinding({
        alias: f.alias.trim(),
        strategyId: f.scope === 'strategy' ? Number(f.strategyId) : null,
        trialId: Number(f.trialId),
        symbol: f.symbol.trim() || null,
        usage: f.usage,
        outputs: Object.keys(outputs).length ? outputs : null,
        decisionThreshold: f.decisionThreshold.trim() ? Number(f.decisionThreshold) : null,
        description: f.description.trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.creating.set(false);
          const w = writeResult(res, 'The binding was not created.');
          if (w.kind === 'ok' && typeof w.data === 'number') {
            this.createOpen.set(false);
            this.form.set({ ...EMPTY_FORM });
            this.touched.set(false);
            this.trialFromLink.set(false);
            this.notice.set(
              `binding:${f.alias.trim()} created. It has no model until a release qualifies into it.`,
            );
            this.load(true);
            this.select(w.data);
          } else this.createError.set(w.message ?? 'The binding was not created.');
        },
        error: (e: unknown) => {
          this.creating.set(false);
          this.createError.set(writeErrorResult(e, 'The binding was not created.').message);
        },
      });
  }

  checkAliases(): void {
    const sid = this.aliasStrategy().trim();
    this.aliasState.set(LOADING);
    this.api
      .checkAliases({
        source: this.aliasSource(),
        symbol: this.aliasSymbol().trim(),
        timeframe: this.aliasTimeframe(),
        strategyId: positiveInt(sid) ? Number(sid) : null,
      })
      .subscribe({
        next: (r) => this.aliasState.set(envelopeState(r, 'The aliases could not be checked.')),
        error: (e: unknown) =>
          this.aliasState.set(failureState(e, 'The aliases could not be checked.')),
      });
  }

  text(v: unknown): string {
    return v === null || v === undefined ? '' : String(v);
  }
}
