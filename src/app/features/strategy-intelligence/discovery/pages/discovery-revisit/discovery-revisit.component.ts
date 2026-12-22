import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { BASIS_LABEL } from '../../model/discovery-logic';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryRevisitCheck } from '../../types/discovery.types';

/**
 * The Revisit admission rule as a dry run (`GET revisits/check`, writes nothing): would a question re-asking ENDED
 * investigation N be admitted now, with an optional control and corrected assumption? Each basis (new data, corrected
 * assumption, materially different control) is shown verified or failed with the engine's evidence.
 */
@Component({
  selector: 'app-discovery-revisit',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <h2>Revisit check</h2>
    <p class="small muted" role="note">
      A dry run of the Revisit rule. Nothing is created, admitted or charged.
    </p>
    <form class="filters" (ngSubmit)="check()" aria-label="Check a revisit">
      <label>
        Prior investigation id (ended)
        <input
          class="input"
          name="prior"
          inputmode="numeric"
          [(ngModel)]="prior"
          data-testid="dq-rv-prior"
        />
      </label>
      <label>
        Control (optional)
        <input
          class="input"
          name="control"
          maxlength="1000"
          [(ngModel)]="control"
          data-testid="dq-rv-control"
        />
      </label>
      <label>
        Corrected assumption (optional, e.g. finding:12)
        <input
          class="input"
          name="corr"
          maxlength="200"
          [(ngModel)]="corrected"
          data-testid="dq-rv-corrected"
        />
      </label>
      <button type="submit" class="btn btn-sm btn-primary" data-testid="dq-rv-check">Check</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="check()" />
    @if (state().data; as r) {
      <section class="panel" aria-labelledby="dq-rv-h" data-testid="dq-rv-result">
        <h3 id="dq-rv-h">
          Investigation
          <a [routerLink]="['/research-studio/intelligence/investigations', r.priorInvestigationId]"
            >#{{ r.priorInvestigationId }}</a
          >:
          <span
            class="pill"
            [class]="'pill tone-' + (r.wouldAdmit ? 'ok' : 'bad')"
            data-testid="dq-rv-verdict"
          >
            {{ r.wouldAdmit ? 'would be admitted' : 'would be refused' }}
          </span>
        </h3>
        @if (!r.priorEnded) {
          <p class="small">
            The prior investigation has not ended: re-asking it is not a Revisit yet.
          </p>
        }
        @if (r.refusalReason) {
          <p class="notice notice--bad small" role="status" data-testid="dq-rv-refusal">
            <span>{{ r.refusalReason }}</span>
          </p>
        }
        <ul class="small">
          @for (b of r.bases; track b.basis) {
            <li [attr.data-testid]="'dq-rv-basis-' + b.basis">
              <span class="pill" [class]="'pill tone-' + (b.verified ? 'ok' : 'bad')">{{
                b.verified ? 'verified' : 'failed'
              }}</span>
              <strong>{{ label(b.basis) }}</strong> — {{ b.evidence }}
            </li>
          } @empty {
            <li class="muted">No basis evaluated.</li>
          }
        </ul>
      </section>
    }
  `,
})
export class DiscoveryRevisitPageComponent {
  private readonly api = inject(DiscoveryApiService);
  prior = '';
  control = '';
  corrected = '';
  readonly problem = signal<string | null>(null);
  readonly state = signal<PanelState<DiscoveryRevisitCheck>>(IDLE);

  label(b: string): string {
    return BASIS_LABEL[b] ?? b;
  }

  check(): void {
    const id = positiveId(this.prior.trim());
    if (id === null) {
      this.problem.set('Name the ended investigation (a positive whole number).');
      return;
    }
    this.problem.set(null);
    this.state.set(LOADING);
    this.api
      .revisitCheck({
        priorInvestigationId: id,
        control: this.control.trim() || null,
        correctedAssumption: this.corrected.trim() || null,
      })
      .subscribe({
        next: (r) => this.state.set(envelopeState(r, 'The engine refused the check.')),
        error: (e) => this.state.set(failureState(e, 'Could not run the check.')),
      });
  }
}
