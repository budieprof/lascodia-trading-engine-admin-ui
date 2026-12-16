import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { type DiffLine, summarize, toHunks } from '../../model/text-diff';

/**
 * A unified line diff: hunks with old/new line numbers and +/− markers (never colour alone), announced as a
 * table so a screen reader reads "line 12, removed, …".
 */
@Component({
  selector: 'app-rs-diff-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = summary();
    <p class="sum" role="status">
      @if (s.identical) {
        {{ label() }}: identical.
      } @else {
        {{ label() }}: <span class="add">+{{ s.added }}</span> /
        <span class="del">−{{ s.removed }}</span> line(s) in {{ hunks().length }} change{{
          hunks().length === 1 ? '' : 's'
        }}.
      }
    </p>
    @if (!s.identical) {
      <div class="scroll" tabindex="0" [attr.aria-label]="label() + ' differences'">
        <table class="diff">
          <caption class="sr-only">
            {{
              label()
            }}:
            {{
              fromLabel()
            }}
            →
            {{
              toLabel()
            }}
          </caption>
          <thead class="sr-only">
            <tr>
              <th scope="col">{{ fromLabel() }} line</th>
              <th scope="col">{{ toLabel() }} line</th>
              <th scope="col">Change</th>
              <th scope="col">Text</th>
            </tr>
          </thead>
          @for (h of hunks(); track $index) {
            <tbody>
              <tr class="hunk">
                <td colspan="4">
                  @@ −{{ h.oldStart }},{{ h.oldCount }} +{{ h.newStart }},{{ h.newCount }} @@
                </td>
              </tr>
              @for (l of h.lines; track $index) {
                <tr [class]="'l l--' + l.op">
                  <td class="n">{{ l.oldLine ?? '' }}</td>
                  <td class="n">{{ l.newLine ?? '' }}</td>
                  <td class="m">
                    <span aria-hidden="true">{{
                      l.op === 'insert' ? '+' : l.op === 'delete' ? '−' : ' '
                    }}</span
                    ><span class="sr-only">{{
                      l.op === 'insert' ? 'added' : l.op === 'delete' ? 'removed' : 'unchanged'
                    }}</span>
                  </td>
                  <td class="t">
                    <code>{{ l.text }}</code>
                  </td>
                </tr>
              }
            </tbody>
          }
        </table>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .sum {
        font-size: 0.82rem;
        margin: 4px 0;
      }
      .add {
        color: var(--profit);
        font-weight: 600;
      }
      .del {
        color: var(--loss);
        font-weight: 600;
      }
      .scroll {
        max-height: 420px;
        overflow: auto;
        border: 1px solid var(--border);
        border-radius: 8px;
      }
      .scroll:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .diff {
        width: 100%;
        border-collapse: collapse;
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
      }
      .hunk td {
        background: color-mix(in srgb, var(--accent, #0071e3) 8%, transparent);
        color: var(--text-tertiary);
        padding: 2px 6px;
      }
      .n {
        width: 3.5em;
        text-align: right;
        color: var(--text-tertiary);
        padding: 0 6px;
        user-select: none;
      }
      .m {
        width: 1.5em;
        text-align: center;
      }
      .t {
        white-space: pre-wrap;
        word-break: break-all;
        padding: 0 6px;
      }
      .t code {
        font: inherit;
      }
      .l--insert {
        background: color-mix(in srgb, var(--profit, #16a34a) 12%, transparent);
      }
      .l--delete {
        background: color-mix(in srgb, var(--loss, #dc2626) 12%, transparent);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class DiffViewComponent {
  readonly lines = input.required<readonly DiffLine[]>();
  readonly label = input('Changes');
  readonly fromLabel = input('Before');
  readonly toLabel = input('After');
  readonly context = input(3);

  readonly summary = computed(() => summarize(this.lines()));
  readonly hunks = computed(() => toHunks(this.lines(), this.context()));
}
