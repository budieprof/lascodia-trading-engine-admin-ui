import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { LOADING, type PanelState } from '../../model/panel-state';
import { coverageSpan, filterSources } from '../../model/data-coverage';
import type { StudyDataSources } from '../../types/data.types';

/**
 * W3 `GET data-sources` (loaded by the Data tab): every instrument the organisation's studies can read, with its identity (asset class, price
 * basis, feed, settlement currency, calendar, time zone, pip size) and the stored history per timeframe — and the
 * sources that need an EXTERNAL provider (stated, never faked).
 */
@Component({
  selector: 'app-rs-data-sources',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, PanelStateComponent],
  template: `
    <section class="panel" aria-labelledby="rs-ds-title" data-testid="rs-data-sources">
      <header class="panel__head">
        <h3 id="rs-ds-title">Data sources</h3>
        <span class="row">
          <label class="field">
            <span>Filter</span>
            <input
              class="input"
              [ngModel]="filter()"
              (ngModelChange)="filter.set($event)"
              placeholder="symbol, asset class, feed…"
              data-testid="rs-ds-filter"
            />
          </label>
          <button
            type="button"
            class="btn btn-sm"
            (click)="reload.emit()"
            [disabled]="state().status === 'loading'"
          >
            Refresh
          </button>
        </span>
      </header>
      <app-rs-panel-state
        [state]="state()"
        emptyText="The engine lists no instruments for this organisation."
        (retry)="reload.emit()"
      />
      @if (state().data; as d) {
        <div class="tbl-wrap">
          <table class="tbl">
            <caption>
              {{
                rows().length
              }}
              of
              {{
                d.instruments.length
              }}
              instrument(s)
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Asset class</th>
                <th scope="col">Price basis</th>
                <th scope="col">Feed</th>
                <th scope="col">Settles in</th>
                <th scope="col">Calendar (time zone)</th>
                <th scope="col">Pip</th>
                <th scope="col">Status</th>
                <th scope="col">Stored history</th>
              </tr>
            </thead>
            <tbody>
              @for (s of rows(); track s.symbol + s.source) {
                <tr [class.sel]="s.symbol.toUpperCase() === studySymbol().toUpperCase()">
                  <th scope="row">{{ s.symbol }}</th>
                  <td>{{ s.assetClass }}</td>
                  <td>{{ s.priceBasis }}</td>
                  <td>
                    <code>{{ s.source }}</code>
                  </td>
                  <td>{{ s.settlementCurrency }}</td>
                  <td>{{ s.calendar }} ({{ s.timeZone }})</td>
                  <td>{{ s.pipSize }}</td>
                  <td>{{ s.status ?? '—' }}</td>
                  <td>
                    @for (c of span(s); track c.timeframe) {
                      <div class="small">
                        {{ c.timeframe }}: {{ c.first ? (c.first | date: 'MMM y' : 'UTC') : '—' }} →
                        {{ c.last ? (c.last | date: 'd MMM y' : 'UTC') : '—' }}
                      </div>
                    } @empty {
                      <span class="muted small">none stored</span>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="9" class="muted">No instrument matches “{{ filter() }}”.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <h4>Side-input kinds</h4>
        <p class="small">
          {{ d.sideInputKinds.join(', ') || '—' }} · economic countries:
          {{ d.economicCountries.join(', ') || '—' }}
        </p>
        @if (d.externalDependencies.length) {
          <h4>Needs an external provider</h4>
          <ul class="small" data-testid="rs-ds-external">
            @for (x of d.externalDependencies; track x) {
              <li><span class="tag tag--warn">External</span> {{ x }}</li>
            }
          </ul>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class DataSourcesComponent {
  readonly studySymbol = input('');
  /** Loaded once by the Data tab (the inputs editor reads the same answer). */
  readonly state = input<PanelState<StudyDataSources>>(LOADING);
  readonly reload = output<void>();
  readonly filter = signal('');
  readonly rows = computed(() =>
    filterSources(this.state().data?.instruments ?? [], this.filter()),
  );
  readonly span = coverageSpan;
}
