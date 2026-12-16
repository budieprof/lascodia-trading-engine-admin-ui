import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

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
  imports: [StudioUtcPipe, DiffViewComponent],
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
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="busy()"
            (click)="choose.emit('merged')"
          >
            Use the merge (both edits)
          </button>
        }
        <button type="button" class="btn" [disabled]="busy()" (click)="choose.emit('mine')">
          Keep this tab’s version
        </button>
        <button
          type="button"
          class="btn"
          data-autofocus
          [disabled]="busy()"
          (click)="choose.emit('theirs')"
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
  `,
  styles: [
    `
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

  cause(c: DraftConflictState['cause']): string {
    return CAUSE[c];
  }

  show(v: unknown): string {
    if (v === undefined) return '—';
    const s = JSON.stringify(v);
    return s.length > 100 ? `${s.slice(0, 99)}…` : s;
  }
}
