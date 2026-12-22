import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { GOVERNANCE_STYLES } from '../governance-styles';
import { ReasonDialogComponent } from '../reason-dialog/reason-dialog.component';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import {
  QUARANTINE_CONFIRM_WORD,
  canReviewQuarantine,
  govUtc,
  quarantineCauseText,
  quarantineStateChip,
  quarantineSubjectLink,
  quarantineSubjectText,
} from '../../model/governance';
import { writeFailure } from '../../model/panel-state';
import type { ResearchQuarantine } from '../../types/governance.types';
import { RkChipComponent } from '@shared/components/research-kit';

/**
 * A table of quarantines (W8 model, W10 dataset-snapshot quarantines included) with the research manager's review:
 * clear (only once the cause no longer holds — the engine refuses otherwise, in its own words) or confirm (kept out of
 * use for good), with a note, the row's edit token and whether descendants follow. Nothing is reviewed from one click.
 *
 * Research kit (2026-12-22): a dense `.rk-table` in a focusable region; the state is a chip (Open = attention,
 * Confirmed = problem, Cleared = good); the subject links to the page that lists it when the row names its study
 * (a dataset snapshot has no page: text); confirming is irreversible, so it takes the typed word CONFIRM, focus starts
 * on Cancel, and "apply to its descendants" starts UNticked — the manager opts in.
 */
@Component({
  selector: 'app-rs-quarantine-review',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ReasonDialogComponent, RkChipComponent],
  template: `
    <div class="rk-table-wrap" tabindex="0" role="region" [attr.aria-label]="caption() + ' table'">
      <table class="rk-table" data-testid="rs-quarantines">
        <caption>
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="num">#</th>
            <th scope="col">Subject</th>
            @if (showStudy()) {
              <th scope="col">Study</th>
            }
            <th scope="col">Cause</th>
            <th scope="col">Reason</th>
            <th scope="col">State</th>
            <th scope="col">Opened (UTC)</th>
            <th scope="col">Review (UTC)</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          @for (q of rows(); track q.id) {
            <tr [attr.data-testid]="'rs-quarantine-' + q.id">
              <td class="num">{{ q.id }}</td>
              <td>
                @if (subjectLink(q); as l) {
                  <a
                    [routerLink]="l.commands"
                    [queryParams]="l.queryParams"
                    [attr.data-testid]="'rs-quarantine-subject-' + q.id"
                    >{{ subject(q) }}</a
                  >
                } @else {
                  {{ subject(q) }}
                  @if (q.subjectType === 'DatasetSnapshot') {
                    <div class="muted small">no page of its own — listed in its runs' dataset</div>
                  }
                }
              </td>
              @if (showStudy()) {
                <td>
                  @if (q.studyId) {
                    <a [routerLink]="['/research-studio', q.studyId]">Study #{{ q.studyId }}</a>
                  } @else {
                    <span class="muted">none</span>
                  }
                </td>
              }
              <td>
                {{ cause(q.cause) }}
                <div class="muted small">source: {{ q.source }}</div>
              </td>
              <td class="wrap">{{ q.reason }}</td>
              <td><rk-chip size="sm" [state]="stateChip(q.state)" /></td>
              <td class="nowrap">
                {{ utc(q.openedAtUtc) }}
                <div class="muted small">by {{ q.openedBy }}</div>
              </td>
              <td>
                @if (q.reviewedAtUtc) {
                  <span class="nowrap">{{ utc(q.reviewedAtUtc) }}</span>
                  <div class="muted small">by {{ q.reviewedBy ?? 'not recorded' }}</div>
                  @if (q.reviewNote) {
                    <div class="small wrap">{{ q.reviewNote }}</div>
                  }
                } @else {
                  <span class="muted">not reviewed</span>
                }
              </td>
              <td class="acts">
                @if (canReview(q)) {
                  <button
                    type="button"
                    class="btn btn-sm"
                    (click)="openReview(q, 'clear')"
                    [attr.data-testid]="'rs-quarantine-clear-' + q.id"
                  >
                    Clear…
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    (click)="openReview(q, 'confirm')"
                    [attr.data-testid]="'rs-quarantine-confirm-' + q.id"
                  >
                    Confirm…
                  </button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (done(); as d) {
      <p class="ok" role="status">{{ d }}</p>
    }

    <app-rs-reason-dialog
      [open]="!!reviewing()"
      [title]="
        reviewing()?.decision === 'clear'
          ? 'Clear quarantine #' + reviewing()?.q?.id + '?'
          : 'Confirm quarantine #' + reviewing()?.q?.id + ' for good?'
      "
      [message]="reviewMessage()"
      [confirmLabel]="reviewing()?.decision === 'clear' ? 'Clear' : 'Confirm quarantine'"
      [tone]="reviewing()?.decision === 'confirm' ? 'danger' : 'primary'"
      [word]="reviewing()?.decision === 'confirm' ? confirmWord : null"
      initialFocus="cancel"
      reasonLabel="Review note"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="review($event)"
      (cancelled)="reviewing.set(null)"
    >
      @if (reviewing(); as r) {
        <dl class="cons">
          <dt>What changes</dt>
          <dd>
            {{
              r.decision === 'clear'
                ? subject(r.q) + ' may be used again.'
                : subject(r.q) + ' is kept out of use for good.'
            }}
          </dd>
          <dt>What does not change</dt>
          <dd>
            {{
              r.decision === 'clear'
                ? 'Withdrawn releases stay withdrawn; descendants stay as they are unless you tick below.'
                : 'Descendants stay as they are unless you tick below.'
            }}
          </dd>
          <dt>Undo</dt>
          <dd>
            {{
              r.decision === 'clear'
                ? 'A research manager can quarantine it again.'
                : 'Cannot be undone.'
            }}
          </dd>
        </dl>
      }
      <label class="check">
        <input
          type="checkbox"
          [ngModel]="includeDescendants()"
          (ngModelChange)="includeDescendants.set($event)"
          data-testid="rs-quarantine-descendants"
        />
        <span
          >Apply to its descendants too (runs, releases, proposals, schedules opened by the same
          cause)</span
        >
      </label>
    </app-rs-reason-dialog>
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      .rk-table-wrap {
        border: 1px solid var(--rk-hairline, var(--border));
      }
      .rk-table caption {
        padding: 8px 10px 6px;
      }
      .nowrap {
        white-space: nowrap;
      }
      .wrap {
        min-width: 12rem;
        overflow-wrap: anywhere;
      }
      .acts {
        white-space: nowrap;
        text-align: right;
      }
      .acts .btn + .btn {
        margin-left: 4px;
      }
      .cons {
        margin: 0;
        display: grid;
        gap: 2px;
        font-size: 13px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 0;
      }
    `,
  ],
})
export class QuarantineReviewComponent {
  private readonly gov = inject(StudioGovernanceApiService);

  readonly rows = input.required<readonly ResearchQuarantine[]>();
  readonly isManager = input(false);
  readonly showStudy = input(true);
  readonly caption = input('Quarantines');
  /** A review succeeded: the caller reloads. */
  readonly reviewed = output<void>();

  readonly reviewing = signal<{ q: ResearchQuarantine; decision: 'clear' | 'confirm' } | null>(
    null,
  );
  /** Opt-in: a review touches only this row unless the manager ticks it (kit §10 — nothing wide by default). */
  readonly includeDescendants = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal<string | null>(null);

  readonly subject = quarantineSubjectText;
  readonly cause = quarantineCauseText;
  readonly subjectLink = quarantineSubjectLink;
  readonly stateChip = quarantineStateChip;
  readonly utc = (v: string | null | undefined) => govUtc(v);
  readonly confirmWord = QUARANTINE_CONFIRM_WORD;

  readonly reviewMessage = computed(() => {
    const r = this.reviewing();
    if (!r) return '';
    return r.decision === 'clear'
      ? `Clearing releases ${this.subject(r.q)} for use again. The engine refuses it while the cause (${this.cause(r.q.cause)}) still holds. Withdrawn releases stay withdrawn.`
      : `Confirming keeps ${this.subject(r.q)} out of use for good. This cannot be undone.`;
  });

  canReview(q: ResearchQuarantine): boolean {
    return canReviewQuarantine(q, this.isManager());
  }

  openReview(q: ResearchQuarantine, decision: 'clear' | 'confirm'): void {
    this.error.set(null);
    this.done.set(null);
    this.includeDescendants.set(false);
    this.reviewing.set({ q, decision });
  }

  review(note: string): void {
    const r = this.reviewing();
    if (!r) return;
    this.busy.set(true);
    this.error.set(null);
    this.gov
      .reviewQuarantine(r.q.id, {
        decision: r.decision,
        note,
        expectedVersion: r.q.version,
        includeDescendants: this.includeDescendants(),
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.status) {
            this.error.set(res.message ?? 'The review was refused.');
            return;
          }
          this.reviewing.set(null);
          this.done.set(
            res.message ??
              `Quarantine #${r.q.id} ${r.decision === 'clear' ? 'cleared' : 'confirmed'}.`,
          );
          this.reviewed.emit();
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(writeFailure(e, 'The review was refused.').message);
        },
      });
  }
}
