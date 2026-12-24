import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule, type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { catchError, map, of, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type {
  BacktestRunDto,
  PagedData,
  ResponseData,
  StrategyDto,
  TradingAccountDto,
} from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkComboboxComponent,
  rkPositiveId,
  type RkComboResult,
  type RkComboSource,
} from '@shared/components/research-kit/rk-combobox.component';
import { envelopeState, failureState } from '@features/research-studio/model/panel-state';
import type { PortfolioRunSummary } from '@features/scripting/backtest/portfolio/portfolio-backtest.types';

import { PICKER_KINDS, pickerOptionOf, type PickerKind } from './smx-id-picker.logic';

/** The kinds whose list read searches on the server (the typed text goes to the engine, debounced by the kit). */
const SERVER_SEARCH: ReadonlySet<PickerKind> = new Set<PickerKind>([
  'strategy',
  'backtest',
  'portfolioBacktest',
]);

/**
 * SMX id picker: a thin wrapper over the kit's `rk-combobox` (kit v4, lifted from this picker) that builds its `source`
 * from the engine's existing list read for each kind — `POST strategy/list` (server search on name / symbol / id,
 * case-insensitive on every provider, `strategies.read`), `POST backtest/list` (server search on symbol / strategy name /
 * error / id since gaps round 2, filtered by `strategyId` when the page knows one, `strategies.read`),
 * `GET portfolio-backtest/list` (paged, server search on name / queued by / cost model / error / id — gaps round 2,
 * `strategies.read`) and `POST trading-account/list` (`accounts.read`, filtered here). Everything
 * else — the combobox, the typed-id path, lazy reads, the forbidden / error notes with Retry, Escape closing only the
 * list, test ids (`<testId>`, `<testId>-option-<id>`, `<testId>-note`) — is the kit's. The form value stays the id AS
 * TEXT (`''` = none), so the pages' drafts, validation and request bodies are unchanged.
 */
@Component({
  selector: 'app-smx-id-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RkComboboxComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SmxIdPickerComponent),
      multi: true,
    },
  ],
  template: `
    <rk-combobox
      [source]="source()"
      [label]="label()"
      [testId]="testId()"
      [inputClass]="inputClass()"
      [placeholder]="placeholder()"
      [hint]="hint()"
      [describedBy]="describedBy()"
      [permitted]="permitted()"
      [emptyText]="emptyText()"
      [reloadKey]="reloadKey()"
      [ngModel]="value()"
      [ngModelOptions]="{ standalone: true }"
      [disabled]="disabled()"
      (ngModelChange)="changed($event)"
      (focusout)="touched()"
    />
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        max-width: 100%;
      }
    `,
  ],
})
export class SmxIdPickerComponent implements ControlValueAccessor {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly kind = input.required<PickerKind>();
  /** The visible label (the control's accessible name starts with it). */
  readonly label = input.required<string>();
  /** The page's existing test id — set on the text box itself, so `fill('42')` keeps working. */
  readonly testId = input<string | null>(null);
  readonly inputClass = input('input input-sm');
  readonly placeholder = input<string | null>(null);
  readonly hint = input<string | null>(null);
  /** Extra ids that describe the box (e.g. the page's live context line). */
  readonly describedBy = input<string | null>(null);
  /** Backtests only: list the runs of this strategy (null = the newest runs of every strategy). */
  readonly strategyId = input<number | string | null>(null);

  readonly value = signal('');
  readonly disabled = signal(false);

  readonly spec = computed(() => PICKER_KINDS[this.kind()]);
  readonly permissionKey = computed(() =>
    this.spec().permission === 'accounts' ? Permission.AccountsRead : Permission.StrategiesRead,
  );
  readonly permitted = computed(() => this.auth.hasPermission(this.permissionKey()));
  readonly backtestFor = computed(() =>
    this.kind() === 'backtest' ? rkPositiveId(this.strategyId()) : null,
  );
  /** A backtest list read for another strategy is stale (the kit re-reads it on the next open). */
  readonly reloadKey = computed(() => this.backtestFor());
  readonly emptyText = computed(() => {
    const sid = this.backtestFor();
    return sid !== null ? `Strategy #${sid} has no backtest runs you can see.` : null;
  });

  readonly source = computed<RkComboSource>(() => {
    const kind = this.kind();
    const spec = this.spec();
    return {
      noun: spec.noun,
      plural: spec.plural,
      placeholder: spec.placeholder,
      permission: this.permissionKey(),
      why: spec.why,
      // The engine searches strategies, backtests and portfolio backtests (gaps round 2); accounts are filtered here.
      serverSearch: SERVER_SEARCH.has(kind),
      load: (query) => this.read(kind, query),
    };
  });

  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};

  // ── ControlValueAccessor (forwarded to the kit combobox through ngModel) ──
  writeValue(v: unknown): void {
    this.value.set(v === null || v === undefined ? '' : String(v));
  }
  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }

  changed(v: string): void {
    this.value.set(v ?? '');
    this.onChange(v ?? '');
  }

  touched(): void {
    this.onTouched();
  }

  // ── the list read for each kind ──
  private read(kind: PickerKind, query: string | null): Observable<RkComboResult> {
    const fallback = `The ${PICKER_KINDS[kind].noun} list could not be read.`;
    const page = <T>(d: PagedData<T>) => (d?.data ?? []) as unknown[];
    const answer = <T>(o: Observable<ResponseData<T>>, rows: (d: T) => unknown[]) =>
      o.pipe(
        map((r): RkComboResult => {
          const st = envelopeState(r, fallback, () => false);
          if (st.status !== 'ready' || st.data === null)
            return {
              status: st.status === 'forbidden' ? 'forbidden' : 'error',
              message: st.message ?? fallback,
            };
          return { status: 'ready', options: rows(st.data).map((x) => pickerOptionOf(kind, x)) };
        }),
        catchError((e: unknown) => {
          const st = failureState(e, fallback);
          return of<RkComboResult>({
            status: st.status === 'forbidden' ? 'forbidden' : 'error',
            message: st.message ?? fallback,
          });
        }),
      );
    switch (kind) {
      case 'strategy':
        return answer(
          this.api.post<ResponseData<PagedData<StrategyDto>>>(
            '/strategy/list',
            {
              currentPage: 1,
              itemCountPerPage: 20,
              filter: query ? { search: query } : {},
              sortBy: 'Id',
              sortDirection: 'desc',
            },
            { silent: true },
          ),
          page,
        );
      case 'backtest': {
        const sid = this.backtestFor();
        return answer(
          this.api.post<ResponseData<PagedData<BacktestRunDto>>>(
            '/backtest/list',
            {
              currentPage: 1,
              itemCountPerPage: 50,
              filter: {
                ...(sid !== null ? { strategyId: sid } : {}),
                ...(query ? { search: query } : {}),
              },
              sortBy: 'Id',
              sortDirection: 'desc',
            },
            { silent: true },
          ),
          page,
        );
      }
      case 'portfolioBacktest':
        return answer(
          this.api.get<ResponseData<PagedData<PortfolioRunSummary>>>(
            `/portfolio-backtest/list?${query ? `search=${encodeURIComponent(query)}&` : ''}currentPage=1&itemCountPerPage=50`,
            { silent: true },
          ),
          page,
        );
      case 'account':
        return answer(
          this.api.post<ResponseData<PagedData<TradingAccountDto>>>(
            '/trading-account/list',
            {
              currentPage: 1,
              itemCountPerPage: 200,
              filter: {},
              sortBy: 'Id',
              sortDirection: 'asc',
            },
            { silent: true },
          ),
          page,
        );
    }
  }
}
