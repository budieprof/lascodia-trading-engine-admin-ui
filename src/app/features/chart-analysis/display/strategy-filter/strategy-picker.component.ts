import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  input,
  output,
  signal,
} from '@angular/core';
import { StrategiesService } from '@core/services/strategies.service';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { StrategyFilter, StrategyScope } from '../display-state';
import {
  candidateLabel,
  DEFAULT_SCOPE,
  SCOPE_KEYS,
  SCOPE_LABELS,
  searchCandidates,
  type StrategyCandidate,
} from './strategy-filter';
import {
  strategyById,
  strategyContextFor,
  strategyNames,
  type StrategyResult,
} from './strategy-search';

/** Match loaded candidates immediately and look beyond the catalogue after a pause. */
@Component({
  selector: 'app-strategy-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    <section
      role="dialog"
      aria-label="Filter strategy fills"
      appModalA11y
      [appModalA11yTrap]="false"
      (dismiss)="dismiss.emit()"
      data-testid="strategy-picker"
    >
      <header>
        <strong>Strategy fills</strong>
        <button type="button" class="btn btn-sm" (click)="clear()">Show all</button>
        <button type="button" class="btn btn-sm" (click)="dismiss.emit()">Close</button>
      </header>
      @if (allowed()) {
        <label
          >Find by name or ID
          <input
            type="search"
            data-autofocus
            [value]="query()"
            (input)="query.set($any($event.target).value)"
          />
        </label>
        <div class="results">
          @for (row of matches(); track row.id) {
            <div class="row">
              <label>
                <input
                  type="checkbox"
                  [checked]="filter().ids.includes(row.id)"
                  (change)="toggle(row)"
                />
                <span
                  >{{ label(row.id, row) }}
                  @if (row.paperTrades !== undefined) {
                    <small>{{ row.paperTrades }} paper trades</small>
                  }
                  @if (row.timelineFills !== undefined) {
                    <small>{{ row.timelineFills }} timeline fills</small>
                  }
                </span>
              </label>
              <button
                type="button"
                class="btn btn-sm"
                [attr.aria-label]="'Only this strategy #' + row.id"
                (click)="only(row)"
              >
                Only this strategy
              </button>
            </div>
          } @empty {
            <span role="status">{{ status() || 'No matching strategies on this symbol' }}</span>
          }
        </div>
        @if (status() && matches().length) {
          <span role="status">{{ status() }}</span>
        }
        <fieldset>
          <legend>Apply to</legend>
          @for (key of keys; track key) {
            <label>
              <input type="checkbox" [checked]="scope()[key]" (change)="toggleScope(key)" />
              {{ labels[key] }}
            </label>
          }
        </fieldset>
        <small>Active account and external exposure stay visible.</small>
      } @else {
        <p>Strategy names are hidden. Requires <code>strategies.read</code>.</p>
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      section {
        color: var(--text-primary);
        padding: 10px 12px;
        font: 12px var(--font-family);
        font-variant-numeric: tabular-nums;
        background: var(--rk-surface);
      }
      header,
      label,
      .row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      header {
        margin-bottom: 8px;
      }
      strong,
      label,
      input[type='search'] {
        flex: 1;
        min-width: 0;
      }
      .results {
        margin-block: 8px;
        max-height: min(32vh, 240px);
        overflow: auto;
      }
      .row {
        border-top: 1px solid var(--rk-hairline);
        min-height: 34px;
      }
      span {
        overflow-wrap: anywhere;
      }
      fieldset {
        display: grid;
        gap: 4px;
        padding: 6px 0;
        border: 0;
        margin: 0;
      }
      legend,
      small {
        display: block;
        color: var(--text-secondary);
        font-size: 11px;
      }
      :focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: 2px;
      }
    `,
  ],
})
export class StrategyPickerComponent {
  private readonly strategies = inject(StrategiesService);

  readonly candidates = input.required<readonly StrategyCandidate[]>();
  readonly filter = input.required<StrategyFilter>();
  readonly symbol = input.required<string>();
  readonly changeFilter = output<StrategyFilter>();
  readonly lookedUp = output<StrategyCandidate>();
  readonly isolate = output<number>();
  readonly dismiss = output<void>();

  protected readonly query = signal('');
  private readonly context = strategyContextFor(this.symbol);
  protected readonly allowed = this.context.allowed;
  protected readonly keys = SCOPE_KEYS;
  protected readonly labels = SCOPE_LABELS;
  protected readonly scope = computed(() => ({ ...DEFAULT_SCOPE, ...this.filter().scope }));
  protected readonly label = candidateLabel;
  private readonly request = computed(() => {
    const term = this.query().trim().replace(/^#/, '');
    if (!term || !this.context.key()) return null;
    const id = /^\d+$/.test(term) ? Number(term) : null;
    if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return null;
    return { term, id, symbol: this.symbol().toUpperCase() };
  });
  private readonly result = linkedSignal({
    source: this.request,
    computation: (request): StrategyResult => ({
      candidates: [],
      notice: !request
        ? ''
        : request.id
          ? 'Looking up #' + request.id + '…'
          : 'Searching strategies…',
    }),
  });
  protected readonly status = computed(() => this.result().notice);
  protected readonly matches = computed(() => {
    const rows = new Map(this.candidates().map((row) => [row.id, row]));
    for (const item of this.result().candidates) {
      const local = rows.get(item.id);
      if (item.unavailable) rows.set(item.id, item);
      else if (!local?.unavailable)
        rows.set(item.id, { ...local, ...item, name: item.name ?? local?.name ?? null });
    }
    for (const id of this.filter().ids)
      if (!rows.has(id)) rows.set(id, { id, name: null, unavailable: true });
    return searchCandidates([...rows.values()], this.query());
  });

  constructor() {
    effect((onCleanup) => {
      const request = this.request();
      if (!request) return;
      const { term, id, symbol } = request;
      let sub: { unsubscribe(): void } | undefined;
      const timer = setTimeout(() => {
        if (this.request() !== request) return;
        const read = id
          ? strategyById(this.strategies, symbol, id)
          : strategyNames(this.strategies, symbol, term);
        sub = read.subscribe((result) => {
          if (this.request() !== request) return;
          this.result.set(result);
          if (id && result.candidates[0]) this.lookedUp.emit(result.candidates[0]);
        });
      }, 250);
      onCleanup(() => {
        clearTimeout(timer);
        sub?.unsubscribe();
      });
    });
  }

  private remember(row: StrategyCandidate): void {
    if (this.request()?.id !== null || row.unavailable) return;
    const match = this.result().candidates.find((item) => item.id === row.id);
    if (match) this.lookedUp.emit(match);
  }

  protected toggle(row: StrategyCandidate): void {
    const id = row.id;
    const { ids } = this.filter();
    if (!ids.includes(id)) this.remember(row);
    this.changeFilter.emit({
      ...this.filter(),
      ids: ids.includes(id) ? ids.filter((n) => n !== id) : [...ids, id],
    });
  }

  protected toggleScope(key: keyof StrategyScope): void {
    this.changeFilter.emit({
      ...this.filter(),
      scope: { ...this.scope(), [key]: !this.scope()[key] },
    });
  }

  protected only(row: StrategyCandidate): void {
    this.remember(row);
    this.isolate.emit(row.id);
    this.dismiss.emit();
  }

  protected clear(): void {
    this.changeFilter.emit({ ...this.filter(), ids: [] });
    this.dismiss.emit();
  }
}
