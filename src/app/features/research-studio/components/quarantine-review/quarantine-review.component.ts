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
  canReviewQuarantine,
  quarantineCauseText,
  quarantineSubjectText,
} from '../../model/governance';
import { writeFailure } from '../../model/panel-state';
import type { ResearchQuarantine } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * A table of quarantines (W8 model, W10 dataset-snapshot quarantines included) with the research manager's review:
 * clear (only once the cause no longer holds — the engine refuses otherwise, in its own words) or confirm (kept out of
 * use for good), with a note, the row's edit token and whether descendants follow. Nothing is reviewed from one click.
 */
@Component({
  selector: 'app-rs-quarantine-review',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, RouterLink, ReasonDialogComponent],
  template: `
    <div class="tbl-wrap" tabindex="0" role="region" aria-label="Quarantines table">
      <table class="tbl" data-testid="rs-quarantines">
        <caption>
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Subject</th>
            @if (showStudy()) {
              <th scope="col">Study</th>
            }
            <th scope="col">Cause</th>
            <th scope="col">Reason</th>
            <th scope="col">State</th>
            <th scope="col">Opened</th>
            <th scope="col">Review</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          @for (q of rows(); track q.id) {
            <tr [attr.data-testid]="'rs-quarantine-' + q.id">
              <td>{{ q.id }}</td>
              <td>
                @if (subjectLink(q); as l) {
                  <a
                    [routerLink]="['/research-studio', q.studyId]"
                    [queryParams]="l"
                    [attr.data-testid]="'rs-quarantine-subject-' + q.id"
                    >{{ subject(q) }}</a
                  >
                } @else {
                  {{ subject(q) }}
                }
              </td>
              @if (showStudy()) {
                <td>
                  @if (q.studyId) {
                    <a [routerLink]="['/research-studio', q.studyId]">Study #{{ q.studyId }}</a>
                  } @else {
                    —
                  }
                </td>
              }
              <td>
                {{ cause(q.cause) }}
                <div class="muted small">{{ q.source }}</div>
              </td>
              <td>{{ q.reason }}</td>
              <td>
                <span
                  class="badge"
                  [class.badge--warn]="q.state === 'Open'"
                  [class.badge--ok]="q.state === 'Cleared'"
                  [class.badge--bad]="q.state === 'Confirmed'"
                  >{{ q.state }}</span
                >
              </td>
              <td>
                {{ q.openedAtUtc | rsUtc: 'd MMM y, HH:mm' }}
                <div class="muted small">{{ q.openedBy }}</div>
              </td>
              <td>
                @if (q.reviewedAtUtc) {
                  {{ q.reviewedBy }} · {{ q.reviewedAtUtc | rsUtc: 'd MMM y' }}
                  @if (q.reviewNote) {
                    <div class="muted small">{{ q.reviewNote }}</div>
                  }
                } @else {
                  <span class="muted">not reviewed</span>
                }
              </td>
              <td>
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
          ? 'Clear quarantine #' + reviewing()?.q?.id
          : 'Confirm quarantine #' + reviewing()?.q?.id
      "
      [message]="reviewMessage()"
      [confirmLabel]="reviewing()?.decision === 'clear' ? 'Clear' : 'Confirm quarantine'"
      [tone]="reviewing()?.decision === 'confirm' ? 'danger' : 'primary'"
      reasonLabel="Review note"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="review($event)"
      (cancelled)="reviewing.set(null)"
    >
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
  styles: [GOVERNANCE_STYLES],
})
export class QuarantineReviewComponent {
  private readonly gov = inject(StudioGovernanceApiService);

  readonly rows = input.required<readonly ResearchQuarantine[]>();
  readonly isManager = input(false);
  readonly showStudy = input(true);
  /** Where the quarantined record is shown in its study (null: no page shows it, e.g. a dataset snapshot). */
  subjectLink(q: ResearchQuarantine): Record<string, string | number> | null {
    if (!q.studyId) return null;
    switch (q.subjectType) {
      case 'Study':
        return { tab: 'sharing' };
      case 'Run':
        return { tab: 'results', run: q.subjectId };
      case 'Release':
        return { tab: 'releases', release: q.subjectId };
      case 'Proposal':
      case 'Schedule':
        return { tab: 'sharing' };
      case 'NotebookSession':
      case 'ModelImport':
        return { tab: 'notebooks' };
      default:
        return null;
    }
  }

  readonly caption = input('Quarantines');
  /** A review succeeded: the caller reloads. */
  readonly reviewed = output<void>();

  readonly reviewing = signal<{ q: ResearchQuarantine; decision: 'clear' | 'confirm' } | null>(
    null,
  );
  readonly includeDescendants = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal<string | null>(null);

  readonly subject = quarantineSubjectText;
  readonly cause = quarantineCauseText;

  readonly reviewMessage = computed(() => {
    const r = this.reviewing();
    if (!r) return '';
    return r.decision === 'clear'
      ? `Clearing releases ${this.subject(r.q)} for use again. The engine refuses it while the cause (${this.cause(r.q.cause)}) still holds. Withdrawn releases stay withdrawn.`
      : `Confirming keeps ${this.subject(r.q)} out of use for good.`;
  });

  canReview(q: ResearchQuarantine): boolean {
    return canReviewQuarantine(q, this.isManager());
  }

  openReview(q: ResearchQuarantine, decision: 'clear' | 'confirm'): void {
    this.error.set(null);
    this.done.set(null);
    this.includeDescendants.set(true);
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
