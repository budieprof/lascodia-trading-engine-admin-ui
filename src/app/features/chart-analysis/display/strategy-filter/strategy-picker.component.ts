import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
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

/** The picker reads loaded names locally. Only a numeric lookup may leave the component (GET). */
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
                  (change)="toggle(row.id)"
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
                (click)="only(row.id)"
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
  private readonly auth = inject(AuthService);
  private readonly strategies = inject(StrategiesService);

  readonly candidates = input.required<readonly StrategyCandidate[]>();
  readonly filter = input.required<StrategyFilter>();
  readonly symbol = input.required<string>();
  readonly changeFilter = output<StrategyFilter>();
  readonly lookedUp = output<StrategyCandidate>();
  readonly isolate = output<number>();
  readonly dismiss = output<void>();

  protected readonly query = signal('');
  protected readonly status = signal('');
  protected readonly allowed = computed(() => this.auth.hasPermission(Permission.StrategiesRead));
  protected readonly keys = SCOPE_KEYS;
  protected readonly labels = SCOPE_LABELS;
  protected readonly scope = computed(() => ({ ...DEFAULT_SCOPE, ...this.filter().scope }));
  protected readonly label = candidateLabel;
  private readonly lookup = signal<StrategyCandidate | null>(null);
  protected readonly matches = computed(() => {
    const rows = new Map(this.candidates().map((row) => [row.id, row]));
    const lookedUp = this.lookup();
    if (lookedUp) rows.set(lookedUp.id, lookedUp);
    for (const id of this.filter().ids)
      if (!rows.has(id)) rows.set(id, { id, name: null, unavailable: true });
    return searchCandidates([...rows.values()], this.query());
  });

  constructor() {
    effect((onCleanup) => {
      const term = this.query().trim().replace(/^#/, '');
      const symbol = this.symbol();
      this.lookup.set(null);
      this.status.set('');
      if (!this.allowed() || !/^\d+$/.test(term)) return;
      const id = Number(term);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      this.status.set('Looking up #' + id + '…');
      const finish = (item: StrategyCandidate) => {
        this.lookup.set(item);
        this.status.set('');
        this.lookedUp.emit(item);
      };
      const unavailable = () => finish({ id, name: null, unavailable: true });
      const failed = () => this.status.set('Strategy lookup unavailable');
      let sub: { unsubscribe(): void } | undefined;
      const timer = setTimeout(() => {
        sub = this.strategies.getById(id).subscribe({
          next: (res) => {
            if (res?.responseCode === '-14' || res?.responseCode === '-403') return unavailable();
            if (!res?.status || !res.data || res.data.id !== id) return failed();
            if (res.data.symbol && res.data.symbol.toUpperCase() !== symbol.toUpperCase()) {
              this.status.set('Strategy #' + id + ' trades a different symbol');
              return;
            }
            finish({ id, name: res.data.name });
          },
          error: (err) => (err?.status === 403 || err?.status === 404 ? unavailable() : failed()),
        });
      }, 250);
      onCleanup(() => {
        clearTimeout(timer);
        sub?.unsubscribe();
      });
    });
  }

  protected toggle(id: number): void {
    const { ids } = this.filter();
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

  protected only(id: number): void {
    this.isolate.emit(id);
    this.dismiss.emit();
  }

  protected clear(): void {
    this.changeFilter.emit({ ...this.filter(), ids: [] });
    this.dismiss.emit();
  }
}
