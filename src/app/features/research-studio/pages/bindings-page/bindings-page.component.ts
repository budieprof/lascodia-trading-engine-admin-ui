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

import { AuthService } from '@core/auth/auth.service';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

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
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { BindingWatchService } from '../../services/binding-watch.service';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type { AliasCheck, BindingRevision, ResearchBinding } from '../../types/deploy.types';
import { StudioUtcPipe } from '../../components/studio-pipes';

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

/**
 * `/research-studio/bindings` (W6, `studio.read`): the organisation's versioned model bindings — what a strategy reads
 * with `lascodia.ml.predict("binding:<alias>")`. Create (`studio.bind`), open one for its revisions, effective
 * intervals, replicas, qualification, rollback, inspector and decision records, and check a Pine source's aliases.
 * Nothing here activates a strategy.
 */
@Component({
  selector: 'app-bindings-page',
  providers: [BindingWatchService],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    PanelStateComponent,
    BindingDetailComponent,
  ],
  styleUrl: '../../components/deploy-shared/deploy.styles.scss',
  template: `
    <app-page-header
      title="Model bindings"
      subtitle="Versioned Research Studio models strategies read as binding:<alias> — research releases qualified through shadow and paper gates, switched only when every replica has loaded them"
    />
    <p class="small"><a routerLink="/research-studio">← Research Studio</a></p>

    <section class="panel" aria-labelledby="rs-bl-title">
      <div class="panel__head">
        <h3 id="rs-bl-title">Bindings</h3>
        <span class="row">
          <label class="field">
            Strategy id
            <input
              class="input"
              inputmode="numeric"
              style="width: 8em"
              [ngModel]="strategyFilter()"
              (ngModelChange)="strategyFilter.set($event)"
              (keydown.enter)="load()"
              data-testid="rs-bindings-strategy"
            />
          </label>
          <label class="row small"
            ><input
              type="checkbox"
              [checked]="includeArchived()"
              (change)="includeArchived.set($any($event.target).checked); load()"
            />
            include archived</label
          >
          <button
            type="button"
            class="btn"
            (click)="load()"
            [disabled]="listState().status === 'loading'"
          >
            Refresh
          </button>
          @if (canBind()) {
            <button
              type="button"
              class="btn btn-primary"
              (click)="toggleCreate()"
              [attr.aria-expanded]="createOpen()"
              data-testid="rs-binding-new"
            >
              New binding…
            </button>
          }
        </span>
      </div>

      @if (createOpen() && canBind()) {
        <form
          class="panel"
          (submit)="$event.preventDefault(); create()"
          aria-labelledby="rs-bc-title"
          data-testid="rs-binding-form"
        >
          <h4 id="rs-bc-title">New binding</h4>
          <p class="muted small">
            The trial fixes the CONTRACT every later revision must match: symbol, timeframe and
            target. A binding has no model until a release qualifies into it.
          </p>
          <div class="row">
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
          </div>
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
          <div class="row mt">
            <label class="field field--grow">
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
              Decision threshold
              <input
                class="input"
                type="number"
                min="0"
                max="1"
                step="0.01"
                [ngModel]="form().decisionThreshold"
                name="threshold"
                (ngModelChange)="patch({ decisionThreshold: text($event) })"
                placeholder="trial's"
              />
            </label>
          </div>
          <label class="field mt">
            Description
            <input
              class="input"
              maxlength="2000"
              [ngModel]="form().description"
              name="description"
              (ngModelChange)="patch({ description: $event })"
            />
          </label>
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
              class="btn btn-primary"
              [disabled]="creating()"
              data-testid="rs-binding-create"
            >
              {{ creating() ? 'Creating…' : 'Create binding' }}
            </button>
            <button type="button" class="btn" (click)="createOpen.set(false)">Cancel</button>
          </div>
        </form>
      }

      @if (notice(); as n) {
        <p class="banner banner--ok" role="status">{{ n }}</p>
      }
      <app-rs-panel-state
        [state]="listState()"
        emptyText="No model binding yet. Create one from a releasable trial (studio.bind)."
        (retry)="load()"
      />
      @if (bindings().length) {
        <div class="scroll">
          <table class="tbl" data-testid="rs-bindings-table">
            <caption class="sr-only">
              Model bindings
            </caption>
            <thead>
              <tr>
                <th scope="col">Alias</th>
                <th scope="col">Scope</th>
                <th scope="col">Market</th>
                <th scope="col">Usage</th>
                <th scope="col">Paper</th>
                <th scope="col">Live</th>
                <th scope="col">Staged</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              @for (b of bindings(); track b.id) {
                <tr [class.sel]="selectedId() === b.id">
                  <th scope="row">
                    <button
                      type="button"
                      class="link"
                      (click)="select(b.id)"
                      [attr.aria-current]="selectedId() === b.id ? 'true' : null"
                      [attr.data-testid]="'rs-binding-open-' + b.id"
                    >
                      binding:{{ b.alias }}
                    </button>
                    @if (b.isArchived) {
                      <span class="badge badge--Superseded">archived</span>
                    }
                  </th>
                  <td>{{ b.scope }}</td>
                  <td>{{ b.symbol }} {{ b.timeframe }}</td>
                  <td>{{ b.usage }}</td>
                  <td>{{ revText(b.activePaper) }}</td>
                  <td>{{ revText(b.activeLive) }}</td>
                  <td>{{ stagedText(b) }}</td>
                  <td class="small">{{ b.createdBy }} · {{ b.createdAtUtc | rsUtc: 'd MMM y' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    @if (selectedId(); as id) {
      <app-rs-binding-detail [bindingId]="id" (closed)="select(null)" (changed)="load(true)" />
    }

    <section class="panel" aria-labelledby="rs-ac-title">
      <h3 id="rs-ac-title">Check a script's model aliases</h3>
      <p class="muted small">
        The engine's preflight of a Pine source: indirect names, conflicting <code>required</code>,
        unknown outputs and more than 8 aliases are refused; each alias is resolved (binding, trial,
        study) with the evidence identity key a backtest would carry.
      </p>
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
      <div class="row mt">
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
            [ngModel]="aliasStrategy()"
            (ngModelChange)="aliasStrategy.set($event)"
        /></label>
        <button
          type="button"
          class="btn"
          [disabled]="
            !aliasSource().trim() || !aliasSymbol().trim() || aliasState().status === 'loading'
          "
          (click)="checkAliases()"
          data-testid="rs-alias-check"
        >
          Check
        </button>
      </div>
      <app-rs-panel-state [state]="aliasState()" emptyText="No answer." (retry)="checkAliases()" />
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
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Alias</th>
                <th scope="col">Kind</th>
                <th scope="col">Resolved</th>
                <th scope="col">Required</th>
                <th scope="col">Outputs</th>
                <th scope="col">Scored bars</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              @for (a of ac.aliases; track a.alias) {
                <tr>
                  <th scope="row">
                    <code>{{ a.alias }}</code>
                  </th>
                  <td>{{ a.kind }}</td>
                  <td>{{ a.resolved ? 'yes' : 'no' }}</td>
                  <td>{{ a.required ? 'yes' : 'no' }}</td>
                  <td>{{ a.outputs.join(', ') }}</td>
                  <td>{{ a.scoredBars }}</td>
                  <td class="small">{{ a.refusal ?? a.description ?? '' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (ac.identityComponents.length) {
          <details>
            <summary>Identity components</summary>
            <ul class="list">
              @for (c of ac.identityComponents; track $index) {
                <li class="mono">{{ c }}</li>
              }
            </ul>
          </details>
        }
      }
    </section>
  `,
})
export class BindingsPageComponent implements OnInit {
  private readonly api = inject(StudioDeployApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** W11c: binding-revision / replica-report pushes tickle a quiet list re-read (the Staged column). */
  private readonly watch = inject(BindingWatchService);

  readonly usages = USAGES;
  readonly meaning = USAGE_MEANING;
  readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

  readonly listState = signal<PanelState<ResearchBinding[]>>(IDLE);
  readonly bindings = computed(() => this.listState().data ?? []);
  readonly includeArchived = signal(false);
  readonly strategyFilter = signal('');
  readonly selectedId = signal<number | null>(null);
  readonly notice = signal<string | null>(null);

  readonly canBind = computed(() => this.auth.hasPermission('studio.bind'));
  readonly createOpen = signal(false);
  readonly form = signal<BindingFormInput>({ ...EMPTY_FORM });
  readonly touched = signal(false);
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  readonly problems = computed(() => bindingFormProblems(this.form()));

  readonly aliasSource = signal('');
  readonly aliasSymbol = signal('');
  readonly aliasTimeframe = signal('H1');
  readonly aliasStrategy = signal('');
  readonly aliasState = signal<PanelState<AliasCheck>>(IDLE);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const b = Number(q.get('binding'));
    if (positiveInt(b)) this.selectedId.set(b);
    const strategy = q.get('strategy');
    if (positiveInt(strategy)) this.strategyFilter.set(String(Number(strategy)));
    if (q.get('new') === '1' && this.canBind()) {
      this.openCreate();
      const trial = q.get('trial');
      if (trial) this.patch({ trialId: trial });
    }
    this.load();
    this.watch.start({
      accept: () => true,
      onTickle: () => this.load(true),
      needsSafetyPoll: () =>
        this.bindings().some((x) => x.revisions.some((r) => r.status === 'Staged')),
    });
  }

  load(quiet = false): void {
    if (!quiet) this.listState.set(LOADING);
    const sid = this.strategyFilter().trim();
    this.api
      .bindings({
        includeArchived: this.includeArchived(),
        strategyId: positiveInt(sid) ? Number(sid) : null,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The bindings could not be read.');
          // A quiet (tickle) read that fails keeps the last answer.
          if (quiet && s.status !== 'ready' && s.status !== 'empty') return;
          this.listState.set(s);
          this.watch.schedule();
        },
        error: (e: unknown) => {
          if (!quiet) this.listState.set(failureState(e, 'The bindings could not be read.'));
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

  revText(r: BindingRevision | null): string {
    return r ? `rev ${r.revisionNumber} · release #${r.releaseId}` : '—';
  }

  stagedText(b: ResearchBinding): string {
    const st = b.revisions.find((r) => r.status === 'Staged');
    return st ? `${st.phase} rev ${st.revisionNumber}` : '—';
  }
}
