import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';

import { fmt, pct, signed } from '../../research-studio.logic';
import {
  availableAfterDecision,
  inputKindLabel,
  inputUsable,
  overBudgetText,
} from '../../model/target-trace';
import type { TargetInputAvailability, TargetPreview, TargetTrace } from '../../types/data.types';

/**
 * One target-preview answer as the engine built it (W4 + W11c): the decisions with entry, barriers, ATR, expiry, outcome,
 * label/class, value, net R, resolution bar and final observation; a selected decision's reason, costs, every input with
 * its availability time, and the price path; the separation proof and cost record; the §5 timing. Used by the target
 * editor (a fresh preview) and by the stored-inspection read-back (an earlier one).
 */
@Component({
  selector: 'app-rs-target-preview-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    @let p = preview();
    @if (overBudget(); as ob) {
      <p class="small warn" role="status" data-testid="rs-te-over-budget">{{ ob }}</p>
    }
    @if (p.diagnostics.length) {
      <ul class="small" [class.problems]="!p.valid">
        @for (d of p.diagnostics; track $index) {
          <li>{{ d.severity }} · {{ d.path }} — {{ d.message }}</li>
        }
      </ul>
    }
    <p class="small">
      {{ p.symbol ?? '' }} · task {{ p.taskType }}
      @if (p.classMap) {
        · classes 0 = {{ p.classMap['0'] }}, 1 = {{ p.classMap['1'] }}
      }
      @if (p.labels; as l) {
        · {{ l.labelled }} labelled · event rate {{ pct(l.eventRate) }} · mean net
        {{ signed(l.meanNetR, 3) }}R
      }
      @if (p.truncated) {
        · window capped
      }
      @if (p.inspectionId) {
        · stored as inspection #{{ p.inspectionId }}
      }
    </p>
    <p class="note">{{ p.note }}</p>
    @if (p.rows.length) {
      <div class="tbl-wrap">
        <table class="tbl" data-testid="rs-te-rows">
          <caption>
            {{
              p.rows.length
            }}
            decision(s) as the engine labels them (select one for its inputs and path)
          </caption>
          <thead>
            <tr>
              <th scope="col">Decision (UTC)</th>
              <th scope="col">ATR</th>
              <th scope="col">Entry</th>
              <th scope="col">Profit</th>
              <th scope="col">Stop</th>
              <th scope="col">Expiry</th>
              <th scope="col">Outcome</th>
              <th scope="col">Label / class</th>
              <th scope="col">Value</th>
              <th scope="col">Net R</th>
              <th scope="col">Resolved on bar</th>
            </tr>
          </thead>
          <tbody>
            @for (r of p.rows; track r.decisionIndex) {
              <tr [class.sel]="selected()?.decisionIndex === r.decisionIndex">
                <th scope="row">
                  <button
                    type="button"
                    class="link"
                    (click)="select(r)"
                    [attr.aria-pressed]="selected()?.decisionIndex === r.decisionIndex"
                  >
                    {{ r.anchorUtc | date: 'd MMM y HH:mm' : 'UTC' }}
                  </button>
                </th>
                <td>{{ fmt(r.atr ?? null, 6) }}</td>
                <td>{{ fmt(r.entryPrice, 5) }}</td>
                <td>{{ fmt(r.profitBarrier, 5) }}</td>
                <td>{{ fmt(r.stopBarrier, 5) }}</td>
                <td>{{ r.expiryUtc | date: 'd MMM HH:mm' : 'UTC' }}</td>
                <td>{{ r.outcome }}</td>
                <td>
                  {{ r.label ?? '—' }}
                  @if (r.className) {
                    ({{ r.className }})
                  }
                </td>
                <td>{{ fmt(r.value, 4) }}</td>
                <td>{{ signed(r.netR, 3) }}</td>
                <td>
                  @if (r.resolveBarOpenUtc) {
                    {{ r.resolveBarOpenUtc | date: 'd MMM HH:mm' : 'UTC' }}
                  } @else {
                    not resolved
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (selected(); as r) {
      <article class="item" aria-label="Selected decision" data-testid="rs-te-row-detail">
        <h5>{{ r.anchorUtc | date: 'd MMM y HH:mm' : 'UTC' }} — {{ r.outcome }}</h5>
        <p class="small">{{ r.reason }}</p>
        <p class="small">
          Earliest entry {{ r.earliestEntryUtc | date: 'd MMM HH:mm' : 'UTC' }} at
          {{ fmt(r.entryPrice, 5) }} · ATR {{ fmt(r.atr ?? null, 6) }}
          @if (r.eventLevel !== null) {
            · event level {{ fmt(r.eventLevel, 5) }}
          }
          @if (r.finalObservationUtc) {
            · final observation {{ r.finalObservationUtc | date: 'd MMM HH:mm' : 'UTC' }}
          }
          @if (r.costs; as c) {
            · costs (R): spread {{ fmt(c.entrySpread, 4) }}, slippage {{ fmt(c.slippage, 4) }},
            commission {{ fmt(c.commission, 4) }}, financing {{ fmt(c.financing, 4) }}
          }
        </p>
        @if (r.inputs?.length) {
          <table class="tbl" data-testid="rs-te-inputs">
            <caption>
              Inputs this decision could read, and when each became available
            </caption>
            <thead>
              <tr>
                <th scope="col">Input</th>
                <th scope="col">Kind</th>
                <th scope="col">Feed</th>
                <th scope="col">Event (UTC)</th>
                <th scope="col">Available (UTC)</th>
                <th scope="col">Age</th>
                <th scope="col">State</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              @for (x of r.inputs!; track x.kind + x.input) {
                <tr [class.muted]="!usable(x)">
                  <th scope="row">
                    <code>{{ x.input }}</code>
                  </th>
                  <td>{{ kindLabel(x.kind) }}</td>
                  <td>{{ x.feed ?? '—' }}</td>
                  <td>
                    {{ x.eventTimeUtc ? (x.eventTimeUtc | date: 'd MMM HH:mm' : 'UTC') : '—' }}
                  </td>
                  <td>
                    {{ x.availableAtUtc ? (x.availableAtUtc | date: 'd MMM HH:mm' : 'UTC') : '—' }}
                    @if (late(x, r)) {
                      <span class="warn" role="alert">after the decision</span>
                    }
                  </td>
                  <td>{{ x.ageMinutes === null ? '—' : fmt(x.ageMinutes, 1) + ' min' }}</td>
                  <td>{{ x.state }}</td>
                  <td>{{ x.value === null ? '—' : fmt(x.value, 6) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (r.path.length) {
          <table class="tbl">
            <caption>
              Price path ({{
                r.path.length
              }}
              bar(s))
            </caption>
            <thead>
              <tr>
                <th scope="col">Bar (UTC)</th>
                <th scope="col">Open</th>
                <th scope="col">High</th>
                <th scope="col">Low</th>
                <th scope="col">Close</th>
                <th scope="col">Exit high</th>
                <th scope="col">Exit low</th>
              </tr>
            </thead>
            <tbody>
              @for (b of r.path; track b.openTimeUtc) {
                <tr [class.sel]="b.openTimeUtc === r.resolveBarOpenUtc">
                  <th scope="row">{{ b.openTimeUtc | date: 'd MMM HH:mm' : 'UTC' }}</th>
                  <td>{{ fmt(b.open, 5) }}</td>
                  <td>{{ fmt(b.high, 5) }}</td>
                  <td>{{ fmt(b.low, 5) }}</td>
                  <td>{{ fmt(b.close, 5) }}</td>
                  <td>{{ fmt(b.exitHigh, 5) }}</td>
                  <td>{{ fmt(b.exitLow, 5) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </article>
    }
    @if (p.separation; as s) {
      <details class="item">
        <summary>
          Separation proof: the target reads {{ s.targetReads.join(', ') }}; feature inputs it
          reads:
          {{ s.intersection.length ? s.intersection.join(', ') : 'none' }}
        </summary>
        <p class="small">
          Future operators {{ s.futureOperators.join(', ') || '—' }} · max future offset
          {{ s.maxFutureOffset }} · feature outputs {{ s.featureInputs.join(', ') || '—' }}
        </p>
        <p class="note">{{ s.enforcement }}</p>
      </details>
    }
    @if (p.costs; as c) {
      <p class="small">
        Costs: spread {{ c.spreadPips }} pips ({{ c.spreadSource }}) · slippage
        {{ c.slippagePips }} pips · commission {{ c.commissionPips }} pips · financing
        {{ c.financing }}
      </p>
    }
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class TargetPreviewViewComponent {
  readonly preview = input.required<TargetPreview>();
  readonly fmt = fmt;
  readonly pct = pct;
  readonly signed = signed;
  readonly kindLabel = inputKindLabel;
  readonly usable = inputUsable;
  private readonly picked = signal<number | null>(null);

  /** The selected decision (reset when another preview arrives: a row index of an older answer is meaningless). */
  readonly selected = computed<TargetTrace | null>(() => {
    const i = this.picked();
    return i === null ? null : (this.preview().rows.find((r) => r.decisionIndex === i) ?? null);
  });
  readonly overBudget = computed(() => overBudgetText(this.preview().timing, 'The target preview'));

  select(r: TargetTrace): void {
    this.picked.set(this.picked() === r.decisionIndex ? null : r.decisionIndex);
  }

  late(x: TargetInputAvailability, r: TargetTrace): boolean {
    return availableAfterDecision(x, r.anchorUtc);
  }
}
