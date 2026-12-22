import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { attributionView, jointGroups } from '../../model/pi-compare';
import { signedMoney } from '../../model/pi-logic';
import { PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioAttributionDto } from '../../types/pi-compare.types';

/**
 * Honest attribution (FR-P08): a member's RECORDED contribution (its own trades), the REMOVAL effect (the account
 * without it, budget left unused), the REPLACEMENT effect (its budget given to the others) and the reduce-control effect
 * — four different questions, four columns, never summed. Joint changes are measured together; single removals in a
 * joint group are not additive (the same freed capacity would be counted twice), and the view says so. Each effect
 * carries its uncertainty (± half-width) when the engine computed one.
 */
@Component({
  selector: 'app-pi-attribution',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-attr-title">
      <h3 id="pi-attr-title">Attribution</h3>
      <p class="muted small">
        Recorded, removal and replacement effects answer different questions and are never added
        together. Amounts are the account's net result in {{ currency() ?? 'its currency' }}.
      </p>
      <app-rs-panel-state
        [state]="state()"
        emptyText="No attribution was recorded for this comparison."
        (retry)="load()"
      />
      @if (rows().length) {
        <div
          class="tbl-wrap"
          tabindex="0"
          role="region"
          aria-label="Table — scrolls sideways when narrow"
        >
          <table class="tbl" data-testid="pi-attr-table">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Scope</th>
                <th scope="col">Recorded contribution</th>
                <th scope="col">Removal effect</th>
                <th scope="col">Replacement effect</th>
                <th scope="col">Reduce-control effect</th>
                <th scope="col">Uncertainty</th>
                <th scope="col">Joint group</th>
              </tr>
            </thead>
            <tbody>
              @for (a of rows(); track a.dto.id) {
                <tr [attr.data-testid]="'pi-attr-row-' + a.dto.memberKey">
                  <th scope="row">
                    @if (a.dto.strategyId) {
                      <a [routerLink]="['/strategies', a.dto.strategyId]">{{ a.dto.memberKey }}</a>
                    } @else {
                      {{ a.dto.memberKey }}
                    }
                    @if (a.alternative) {
                      <br /><span class="muted small">{{ a.alternative }}</span>
                    }
                  </th>
                  <td>{{ a.scope ?? '—' }}</td>
                  <td>{{ effect(a.dto.recordedContribution) }}</td>
                  <td data-testid="pi-attr-removal">{{ effect(a.dto.removalEffect) }}</td>
                  <td data-testid="pi-attr-replacement">{{ effect(a.dto.replacementEffect) }}</td>
                  <td>{{ effect(a.dto.reduceControlEffect) }}</td>
                  <td>
                    {{ a.halfWidth === null ? 'not computed' : '± ' + a.halfWidth.toFixed(2) }}
                    @if (a.dto.computationId) {
                      <span class="muted small">(computation #{{ a.dto.computationId }})</span>
                    }
                  </td>
                  <td>{{ a.dto.jointGroupKey ?? '—' }}</td>
                </tr>
                @if (a.notes.length) {
                  <tr>
                    <td colspan="8" class="small muted">
                      @for (n of a.notes; track n[0]) {
                        <span
                          ><strong>{{ n[0] }}</strong
                          >: {{ n[1] }}.
                        </span>
                      }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        @if (groups().length) {
          <p class="notice notice--warn small" role="status" data-testid="pi-attr-joint">
            Measured together: {{ groups().join(', ') }}. The single removals in a joint group are
            not additive — removing two members separately frees the same capacity twice.
          </p>
        }
      }
    </section>
  `,
})
export class PiAttributionComponent implements OnInit {
  readonly comparisonId = input.required<number>();
  /** The account currency from the comparison's frozen start state (null = not sent). */
  readonly currency = input<string | null>(null);
  private readonly api = inject(PiCompareApiService);

  readonly state = signal<PanelState<PortfolioAttributionDto[]>>(LOADING);
  readonly rows = computed(() => (this.state().data ?? []).map(attributionView));
  readonly groups = computed(() => jointGroups(this.state().data ?? []));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set(LOADING);
    this.api.attribution(this.comparisonId()).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the attribution.')),
      error: (e) => this.state.set(failureState(e, 'Could not load the attribution.')),
    });
  }

  effect(v: number | null): string {
    return v === null ? 'not measured' : signedMoney(v, this.currency());
  }
}
