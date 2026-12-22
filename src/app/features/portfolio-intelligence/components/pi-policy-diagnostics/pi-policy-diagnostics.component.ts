import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { severityTone, sortDiagnostics, unsafeRule } from '../../model/pi-author';
import type { PolicyDiagnostic } from '../../types/pi-author.types';

/**
 * The engine's diagnostics of a policy source (`POST policies/validate`, or a refused save's `-11`): severity, the stable
 * CODE, the engine path, line and column, and the engine's message. Unsafe-rule refusals (forbidden capabilities,
 * observations not known at the decision, future windows, unbounded computation) carry a headline beside the named
 * code. Each row is a button: activating it moves the source caret to that line and column.
 */
@Component({
  selector: 'app-pi-policy-diagnostics',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sorted().length === 0) {
      <p class="small ok" role="status" data-testid="pi-diag-none">
        {{ emptyText() }}
      </p>
    } @else {
      <p class="strip" role="status" data-testid="pi-diag-summary">
        <span class="cnt cnt--bad" [class.cnt--zero]="!counts().errors"
          ><span aria-hidden="true">■</span> {{ counts().errors }} error(s)</span
        >
        <span class="cnt cnt--warn" [class.cnt--zero]="!counts().warnings"
          ><span aria-hidden="true">▲</span> {{ counts().warnings }} warning(s)</span
        >
        <span class="cnt cnt--info" [class.cnt--zero]="!counts().info"
          ><span aria-hidden="true">◆</span> {{ counts().info }} note(s)</span
        >
      </p>
      <ul class="diags" data-testid="pi-diag-list">
        @for (d of sorted(); track $index) {
          <li>
            <button
              type="button"
              class="diag"
              [class]="'diag diag--' + tone(d.severity)"
              (click)="jump.emit(d)"
              [disabled]="!d.line"
              [attr.data-testid]="'pi-diag-' + d.code"
            >
              <span class="sev">{{ d.severity }}</span>
              <code class="code">{{ d.code }}</code>
              <code class="path">{{ d.path }}</code>
              <span class="pos">{{
                d.line ? 'line ' + d.line + ', column ' + (d.column ?? 1) : 'no position'
              }}</span>
              @if (unsafe(d.code); as u) {
                <strong class="unsafe" [attr.data-testid]="'pi-diag-unsafe-' + d.code"
                  >Unsafe rule refused: {{ u }}</strong
                >
              }
              <span class="msg">{{ d.message }}</span>
              @if (d.line) {
                <span class="sr-only"> — go to source</span>
              }
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: [
    `
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .strip {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 0 0 6px;
      }
      .cnt {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        padding: 0 8px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.7;
        background: color-mix(in srgb, currentColor 11%, transparent);
      }
      .cnt--bad {
        color: var(--rk-tone-bad, var(--loss, #b91c1c));
      }
      .cnt--warn {
        color: var(--rk-tone-warn, var(--warning, #8f5300));
      }
      .cnt--info {
        color: var(--rk-tone-info, var(--accent, #2563eb));
      }
      .cnt--zero {
        color: var(--text-secondary);
      }
      .diags {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 4px;
      }
      .diag {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 8px;
        width: 100%;
        text-align: left;
        background: none;
        border: 1px solid var(--rk-hairline, var(--border));
        border-left-width: 4px;
        border-radius: 6px;
        padding: 4px 8px;
        cursor: pointer;
        font: inherit;
        color: inherit;
        overflow-wrap: anywhere;
      }
      .diag:disabled {
        cursor: default;
      }
      .diag--bad {
        border-left-color: var(--rk-tone-bad, var(--loss, #b91c1c));
      }
      .diag--warn {
        border-left-color: var(--rk-tone-warn, var(--warning, #8f5300));
      }
      .diag--info {
        border-left-color: var(--accent, #2563eb);
      }
      .sev {
        font-weight: 600;
      }
      .msg {
        flex-basis: 100%;
      }
      .unsafe {
        flex-basis: 100%;
        color: var(--rk-tone-bad, var(--loss, #b91c1c));
      }
      .ok {
        color: var(--rk-tone-ok, var(--profit, #15803d));
      }
      .diag:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
    `,
  ],
})
export class PiPolicyDiagnosticsComponent {
  readonly diagnostics = input<readonly PolicyDiagnostic[]>([]);
  readonly emptyText = input('No diagnostics: the engine accepts this source.');
  readonly jump = output<PolicyDiagnostic>();

  readonly sorted = computed(() => sortDiagnostics(this.diagnostics()));
  readonly counts = computed(() => {
    const d = this.diagnostics();
    return {
      errors: d.filter((x) => x.severity === 'Error').length,
      warnings: d.filter((x) => x.severity === 'Warning').length,
      info: d.filter((x) => x.severity !== 'Error' && x.severity !== 'Warning').length,
    };
  });
  readonly tone = severityTone;
  readonly unsafe = unsafeRule;
}
