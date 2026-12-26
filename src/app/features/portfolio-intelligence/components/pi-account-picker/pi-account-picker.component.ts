import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData, TradingAccountDto } from '@core/api/api.types';
import { SelectValueDirective } from '@shared/directives/select-value.directive';

let nextId = 0;

/**
 * An account filter as a PICKER (PI brief E6: pickers instead of raw id boxes). It reads the organisation's trading
 * accounts once (`POST trading-account/list`, the read the Accounts page makes; it needs `accounts.read`). While that read
 * is pending, refused or failed, the control falls back to the account-id box it replaces — the filter keeps working for
 * a `portfolio.read`-only person. The chosen id is emitted as a number (null = all accounts); the page sends exactly the
 * request it always sent. `testId` goes on the control itself (select or input), so existing selectors keep working.
 */
@Component({
  selector: 'app-pi-account-picker',
  standalone: true,
  imports: [SelectValueDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: inline-flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      max-width: 100%;
      font-size: 11px;
      color: var(--text-secondary);
    }
    select,
    input {
      height: 28px;
      padding: 0 6px;
      font-size: 12.5px;
      max-width: 100%;
      min-width: 9rem;
    }
  `,
  template: `
    <label [attr.for]="controlId">{{ label() }}</label>
    @if (accounts(); as list) {
      <select
        class="input"
        [id]="controlId"
        [appSelectValue]="value()"
        (change)="pick($any($event.target).value)"
        [attr.data-testid]="testId()"
      >
        <option value="">{{ allLabel() }}</option>
        @for (a of list; track a.id) {
          <option [value]="'' + a.id">
            #{{ a.id }} {{ a.accountName ?? '' }}{{ a.currency ? ' · ' + a.currency : '' }}
          </option>
        }
        @if (unknownValue()) {
          <option [value]="'' + value()">#{{ value() }} (not in your account list)</option>
        }
      </select>
    } @else {
      <input
        class="input"
        [id]="controlId"
        inputmode="numeric"
        autocomplete="off"
        placeholder="Account id"
        [value]="value() === null ? '' : '' + value()"
        (change)="pick($any($event.target).value)"
        [attr.data-testid]="testId()"
      />
    }
  `,
})
export class PiAccountPickerComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly value = input<number | null>(null);
  readonly label = input('Account');
  readonly allLabel = input('All accounts');
  readonly testId = input<string | null>(null);
  readonly valueChange = output<number | null>();
  /** Emitted with the raw text when the fallback box holds something that is not an id (the page may refuse it). */
  readonly invalidText = output<string>();

  readonly controlId = `pi-account-picker-${nextId++}`;
  readonly accounts = signal<TradingAccountDto[] | null>(null);
  readonly unknownValue = computed(() => {
    const v = this.value();
    const list = this.accounts();
    return v !== null && !!list && !list.some((a) => a.id === v);
  });

  ngOnInit(): void {
    this.api
      .post<ResponseData<PagedData<TradingAccountDto>>>(
        '/trading-account/list',
        { currentPage: 1, itemCountPerPage: 200, filter: {}, sortBy: 'Id', sortDirection: 'asc' },
        { silent: true },
      )
      .subscribe({
        next: (r) => this.accounts.set(r?.status && r.data?.data?.length ? r.data.data : null),
        error: () => this.accounts.set(null),
      });
  }

  pick(raw: string): void {
    const t = (raw ?? '').trim();
    if (t === '') {
      this.valueChange.emit(null);
      return;
    }
    if (/^\d+$/.test(t) && Number(t) > 0) {
      this.valueChange.emit(Number(t));
      return;
    }
    this.invalidText.emit(t);
  }
}
