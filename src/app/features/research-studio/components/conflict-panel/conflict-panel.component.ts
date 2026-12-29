import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import type { DraftConflictState } from '../../model/draft-conflict';
import { DiffViewComponent } from '../diff-view/diff-view.component';
import { StudioUtcPipe } from '../studio-pipes';

export type ConflictChoice = 'merged' | 'mine' | 'theirs';

const CAUSE: Record<DraftConflictState['cause'], string> = {
  saveRefused:
    'The save was refused: the draft was saved elsewhere since this editor loaded it. Nothing was overwritten.',
  otherTab:
    'Another tab of this browser saved this study’s draft while this tab has unsaved edits.',
  otherSession:
    'Someone (or another device) saved this study’s draft while this tab has unsaved edits.',
  recovery:
    'Edits recovered from this browser started from an older draft; the draft has been saved since.',
};

/**
 * Two edits of one draft, side by side (plan §9: preserve both edits and show a comparison). Both versions are
 * kept as copies until the person decides; a clean three-way merge is offered when the edits touch different
 * places; whatever is chosen is saved against the version just compared, so a third concurrent save is refused
 * again rather than overwritten.
 */
@Component({
  selector: 'app-rs-conflict-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, DiffViewComponent, ConfirmDialogComponent],
  template: `
    @let c = conflict();
    <section class="conflict" role="region" aria-labelledby="rs-conflict-title">
      <h3 id="rs-conflict-title">Two versions of this draft</h3>
      <p>{{ cause(c.cause) }}</p>
      <p class="muted small">
        Saved draft: version {{ c.theirsVersion }}
        @if (c.theirsBy) {
          by {{ c.theirsBy }}
        }
        @if (c.theirsAtUtc) {
          at {{ c.theirsAtUtc | rsUtc: 'd MMM, HH:mm:ss' }}
        }
        . Both versions are kept as copies under History until you choose.
      </p>

      @if (c.merge.clean) {
        <p class="ok" role="status">The two edits touch different places and merge cleanly.</p>
      } @else {
        <p class="warn" role="status">
          The edits overlap:
          @if (c.merge.documentConflicts.length) {
            {{ c.merge.documentConflicts.length }} place(s) in the document;
          }
          @if (c.merge.programConflicts.length) {
            {{ c.merge.programConflicts.length }} in the feature program;
          }
          @if (c.merge.nameConflict) {
            the name (“{{ c.merge.nameConflict.mine }}” here, “{{ c.merge.nameConflict.theirs }}”
            saved);
          }
          @if (!c.merge.documentParses && !c.merge.documentConflicts.length) {
            the merged document would not be valid JSON;
          }
          choose a version, then edit.
        </p>
      }

      <div class="actions" role="group" aria-label="Resolve the conflict">
        @if (c.merge.clean) {
          <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="ask('merged')">
            Use the merge (both edits)
          </button>
        }
        <button type="button" class="btn" [disabled]="busy()" (click)="ask('mine')">
          Keep this tab’s version
        </button>
        <button
          type="button"
          class="btn"
          data-autofocus
          [disabled]="busy()"
          (click)="ask('theirs')"
        >
          Take the saved version
        </button>
        <button
          type="button"
          class="link"
          (click)="details.set(!details())"
          [attr.aria-expanded]="details()"
        >
          {{ details() ? 'Hide' : 'Show' }} the comparison
        </button>
      </div>

      @if (details()) {
        <h4>Settings that differ (saved → this tab)</h4>
        @if (c.mineVsTheirs.planChanges.length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Settings that differ">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Setting</th>
                  <th scope="col">Saved</th>
                  <th scope="col">This tab</th>
                </tr>
              </thead>
              <tbody>
                @for (ch of c.mineVsTheirs.planChanges; track ch.path) {
                  <tr>
                    <td>
                      <code>{{ ch.path }}</code>
                    </td>
                    <td>
                      <code>{{ show(ch.before) }}</code>
                    </td>
                    <td>
                      <code>{{ show(ch.after) }}</code>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted small">No resolved setting differs.</p>
        }
        <app-rs-diff-view
          [lines]="c.mineVsTheirs.document"
          label="Document"
          fromLabel="Saved"
          toLabel="This tab"
        />
        <app-rs-diff-view
          [lines]="c.mineVsTheirs.program"
          label="Feature program"
          fromLabel="Saved"
          toLabel="This tab"
        />
      }
    </section>

    <!-- Kit §10: each choice saves or replaces the editor — it asks first; focus starts on Cancel. -->
    <app-confirm-dialog
      [open]="pending() !== null"
      [title]="confirmText().title"
      [message]="confirmText().message"
      [confirmLabel]="confirmText().confirm"
      [loading]="busy()"
      (confirm)="confirmChoice()"
      (cancelled)="pending.set(null)"
    >
      <dl class="cons" data-testid="rs-conflict-confirm">
        <dt>What does not change</dt>
        <dd>Both sides are kept as copies under History (this browser) until you drop them.</dd>
        <dt>Undo</dt>
        <dd>Load either copy from History into the draft.</dd>
      </dl>
    </app-confirm-dialog>
  `,
  styles: [
    `
      .cons {
        margin: 8px 0 0;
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
      .conflict {
        border: 1px solid var(--warning, #ff9500);
        border-radius: 10px;
        padding: 12px;
        margin: 8px 0;
        font-size: 0.88rem;
      }
      h3 {
        margin: 0 0 6px;
        font-size: 1rem;
      }
      h4 {
        margin: 12px 0 4px;
        font-size: 0.88rem;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.8rem;
      }
      .ok {
        color: var(--profit);
      }
      .warn {
        color: var(--warning, #ff9500);
      }
      .actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: center;
        margin: 8px 0;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .btn-primary {
        background: var(--accent, #0071e3);
        color: var(--accent-contrast, #fff);
        border-color: transparent;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.85rem;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
        word-break: break-word;
      }
    `,
  ],
})
export class ConflictPanelComponent {
  readonly conflict = input.required<DraftConflictState>();
  readonly busy = input(false);
  readonly choose = output<ConflictChoice>();
  readonly details = signal(true);
  /** The choice awaiting confirmation (null = none). `choose` fires only after it is confirmed. */
  readonly pending = signal<ConflictChoice | null>(null);
  readonly confirmText = computed(() => {
    const v = this.conflict().theirsVersion;
    switch (this.pending()) {
      case 'merged':
        return {
          title: 'Save the merge?',
          message: `Saves both edits, merged, as the new draft (against version ${v}).`,
          confirm: 'Save the merge',
        };
      case 'mine':
        return {
          title: 'Save this tab’s version?',
          message: `Saves this tab’s edits over the saved draft version ${v}; the other edits are dropped from the draft.`,
          confirm: 'Save this tab’s version',
        };
      case 'theirs':
        return {
          title: 'Take the saved version?',
          message: `Replaces this tab’s edits with the saved draft version ${v}.`,
          confirm: 'Take the saved version',
        };
      default:
        return { title: '', message: '', confirm: 'Confirm' };
    }
  });

  ask(c: ConflictChoice): void {
    this.pending.set(c);
  }

  confirmChoice(): void {
    const c = this.pending();
    if (!c) return;
    this.pending.set(null);
    this.choose.emit(c);
  }

  cause(c: DraftConflictState['cause']): string {
    return CAUSE[c];
  }

  show(v: unknown): string {
    if (v === undefined) return '—';
    const s = JSON.stringify(v);
    return s.length > 100 ? `${s.slice(0, 99)}…` : s;
  }
}
