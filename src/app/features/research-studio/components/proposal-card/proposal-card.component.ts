import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';

import { GOVERNANCE_STYLES } from '../governance-styles';
import { DiffViewComponent } from '../diff-view/diff-view.component';
import {
  parseProposalDiff,
  proposalBudget,
  proposalPhase,
  type AcceptOffer,
} from '../../model/governance';
import type { ResearchProposal } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';
import { personText, revisionByIdText } from '../../model/studio-format';
import type { ResearchStudyRevisionSummary } from '../../research-studio.types';

/**
 * One proposed experiment as an APPROVAL CARD (the assistant's — or a schedule's, or a person's — only Studio write):
 * who proposed it and for whom, generator + version, reason, the unified source diff against its base, planned trials
 * and fits with the estimate against the proposal's own trial and compute budgets, expiry and status. Proposing froze
 * nothing and spent nothing; only a PERSON accepts (studio.edit; studio.run to queue its run) or rejects with a note.
 */
@Component({
  selector: 'app-rs-proposal-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, DecimalPipe, PercentPipe, DiffViewComponent],
  template: `
    @let p = proposal();
    @let b = budget();
    <article
      class="gv-card card"
      [attr.aria-labelledby]="'rs-prop-' + p.id"
      [attr.data-testid]="'rs-proposal-' + p.id"
    >
      <header class="gv-head">
        <h4 [id]="'rs-prop-' + p.id">Proposal #{{ p.id }} — {{ p.origin }}</h4>
        <span
          class="badge"
          [class.badge--warn]="phase() === 'open'"
          [class.badge--ok]="p.status === 'Accepted' || p.status === 'Completed'"
          [class.badge--bad]="
            p.status === 'Rejected' ||
            p.status === 'BudgetExceeded' ||
            p.status === 'Failed' ||
            p.status === 'Quarantined'
          "
        >
          {{ phase() === 'expired' ? 'Expired (undecided)' : p.status }}
        </span>
      </header>
      <p class="reason">{{ p.reason }}</p>
      <dl class="meta small">
        <div>
          <dt>Proposed by</dt>
          <dd>
            {{ p.initiatedBy }}
            @if (p.onBehalfOfAdminUserId || p.onBehalfOfDisplayName) {
              (on behalf of
              <span data-testid="rs-proposal-on-behalf">{{
                personText(p.onBehalfOfDisplayName, p.onBehalfOfAdminUserId)
              }}</span>)
            }
            @if (p.scheduleId) {
              · schedule #{{ p.scheduleId }}
            }
          </dd>
        </div>
        <div>
          <dt>Generator</dt>
          <dd>{{ p.generatorName }} {{ p.generatorVersion }}</dd>
        </div>
        <div>
          <dt>Base</dt>
          <dd data-testid="rs-proposal-base">
            {{ p.baseRevisionId ? revisionText(p.baseRevisionId) : 'the draft' }}
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{{ p.createdAtUtc | rsUtc: 'd MMM y, HH:mm' }}</dd>
        </div>
        <div>
          <dt>{{ phase() === 'open' ? 'Expires' : 'Expiry' }}</dt>
          <dd>{{ p.expiresAtUtc | rsUtc: 'd MMM y, HH:mm' }}</dd>
        </div>
        <div>
          <dt>Run</dt>
          <dd>{{ p.queueRun ? 'requested on acceptance' : 'not requested (freeze only)' }}</dd>
        </div>
      </dl>
      <div
        class="rk-table-wrap"
        tabindex="0"
        role="region"
        [attr.aria-label]="'Proposal budgets · #' + p.id"
      >
        <table class="tbl budget">
          <caption> Plan against the proposal's budgets </caption>
          <thead>
            <tr>
              <th scope="col">Budget</th>
              <th scope="col">Planned</th>
              <th scope="col">Limit</th>
              <th scope="col">Use</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Trials</th>
              <td>{{ p.plannedTrials }} ({{ p.plannedFits }} fits)</td>
              <td>{{ p.trialBudget }}</td>
              <td>
                <span
                  class="bar"
                  [class.bar--over]="b.overTrials"
                  role="img"
                  [attr.aria-label]="(b.trialsShare ?? 0 | percent) + ' of the trial budget'"
                  ><span
                    [style.width.%]="
                      (b.trialsShare ?? 0) * 100 > 100 ? 100 : (b.trialsShare ?? 0) * 100
                    "
                  ></span
                ></span>
                {{ b.trialsShare === null ? '—' : (b.trialsShare | percent) }}
              </td>
            </tr>
            <tr>
              <th scope="row">Compute</th>
              <td>
                {{
                  p.estimatedSeconds === null
                    ? 'no estimate'
                    : (p.estimatedSeconds | number: '1.0-0') + ' s estimated'
                }}
                @if (p.actualSeconds !== null) {
                  · {{ p.actualSeconds | number: '1.0-0' }} s used
                }
              </td>
              <td>{{ p.computeBudgetSeconds }} s</td>
              <td>
                <span
                  class="bar"
                  [class.bar--over]="b.overCompute"
                  role="img"
                  [attr.aria-label]="(b.computeShare ?? 0 | percent) + ' of the compute budget'"
                  ><span
                    [style.width.%]="
                      (b.computeShare ?? 0) * 100 > 100 ? 100 : (b.computeShare ?? 0) * 100
                    "
                  ></span
                ></span>
                {{ b.computeShare === null ? '—' : (b.computeShare | percent) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <details class="diff" [open]="phase() === 'open'">
        <summary>Proposed changes</summary>
        @for (s of sections(); track s.label) {
          @if (s.unchanged) {
            <p class="muted small">{{ s.label }}: unchanged.</p>
          } @else if (s.tooLarge) {
            <p class="muted small">
              {{ s.label }}: too large for a line diff (the engine records both SHA-256s).
            </p>
          } @else {
            <app-rs-diff-view
              [lines]="s.lines"
              [label]="s.label"
              fromLabel="Base"
              toLabel="Proposed"
              [context]="0"
            />
          }
        } @empty {
          <p class="muted small">No diff recorded.</p>
        }
      </details>
      @if (p.decidedBy) {
        <p class="small">
          Decided by {{ p.decidedBy }} · {{ p.decidedAtUtc | rsUtc: 'd MMM y, HH:mm' }}
          @if (p.decisionNote) {
            — {{ p.decisionNote }}
          }
        </p>
      }
      @if (p.revisionId || p.runId) {
        <p class="small">
          @if (p.revisionId) {
            {{ capitalise(revisionText(p.revisionId)) }} frozen.
          }
          @if (p.runId) {
            <button type="button" class="link" (click)="openRun.emit(p.runId)">
              Open run #{{ p.runId }}
            </button>
          }
        </p>
      }
      @if (phase() === 'open') {
        <p class="note" [class.note--warn]="!offer().can">{{ offer().note }}</p>
        @if (offer().can) {
          <div class="row">
            <button
              type="button"
              class="btn btn-primary"
              (click)="accept.emit(p)"
              [attr.data-testid]="'rs-proposal-accept-' + p.id"
            >
              {{ offer().queueRun ? 'Accept and run…' : 'Accept (freeze only)…' }}
            </button>
            <button
              type="button"
              class="btn"
              (click)="reject.emit(p)"
              [attr.data-testid]="'rs-proposal-reject-' + p.id"
            >
              Reject…
            </button>
          </div>
        }
      }
    </article>
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      .reason {
        margin: 0.25rem 0 0.5rem;
      }
      .meta {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
        gap: 0.25rem 1rem;
        margin: 0 0 0.5rem;
      }
      .meta dt {
        color: var(--text-secondary);
      }
      .meta dd {
        margin: 0;
      }
      .budget td {
        white-space: nowrap;
      }
      .bar {
        display: inline-block;
        vertical-align: middle;
        width: 6rem;
      }
      .diff {
        margin: 0.5rem 0;
      }
    `,
  ],
})
export class ProposalCardComponent {
  readonly proposal = input.required<ResearchProposal>();
  readonly offer = input.required<AcceptOffer>();
  readonly accept = output<ResearchProposal>();
  readonly reject = output<ResearchProposal>();
  readonly openRun = output<number>();
  /** The study's revisions: the proposal names its base (and frozen) revision by id; the card shows the number. */
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);

  readonly personText = personText;
  revisionText(id: number): string {
    return revisionByIdText(this.revisions(), id);
  }
  capitalise(s: string): string {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
  }

  readonly phase = computed(() => proposalPhase(this.proposal()));
  readonly budget = computed(() => proposalBudget(this.proposal()));
  readonly sections = computed(() => parseProposalDiff(this.proposal().sourceDiff));
}
