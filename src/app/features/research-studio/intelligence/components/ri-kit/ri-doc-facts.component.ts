import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { RkFactGridComponent, type RkFact } from '@shared/components/research-kit';

import { docFacts, type DocFieldSpec } from '../../model/ri-doc';
import { prettyJson } from '../../model/ri-logic';

/**
 * "Document as facts" (redesign brief §3.5): an engine JSON document (stop trigger / progress, comparison volume,
 * boundary premises, deployment preconditions, performance payload …) as labelled facts with units — known keys first in
 * the caller's order, the other top-level scalars after them in the engine's order — and the whole document, verbatim,
 * under a collapsed "As recorded" (mono, copyable). Nothing is dropped: a nested value the grid cannot show as one fact
 * is summarised ("3 items", "4 fields") and is in "As recorded". Agent output does NOT go here (it is untrusted text —
 * `app-ri-transcript`).
 */
@Component({
  selector: 'app-ri-doc-facts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkFactGridComponent],
  template: `
    @if (facts().length) {
      <rk-fact-grid [facts]="facts()" [columns]="columns()" />
    } @else if (!hasDoc()) {
      <p class="none">{{ emptyText() }}</p>
    }
    @if (hasDoc()) {
      <details class="raw" [attr.data-testid]="testId()">
        <summary>{{ rawLabel() }}</summary>
        <div class="raw__bar">
          <button type="button" class="btn btn-sm" (click)="copy()">
            {{ copied() ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <pre class="pre" tabindex="0" [attr.aria-label]="rawLabel()">{{ text() }}</pre>
      </details>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .none {
        margin: 0;
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      .raw {
        margin-top: 6px;
        font-size: 12px;
      }
      .raw > summary {
        cursor: pointer;
        color: var(--accent);
      }
      .raw__bar {
        display: flex;
        justify-content: flex-end;
        margin: 4px 0;
      }
      .pre {
        margin: 0;
        max-height: 320px;
        overflow: auto;
        padding: 8px 10px;
        border-radius: 6px;
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .pre:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
    `,
  ],
})
export class RiDocFactsComponent {
  /** The document (object, or a JSON string). */
  readonly doc = input<unknown>(null);
  /** Known keys with their labels / units, in reading order. */
  readonly fields = input<readonly DocFieldSpec[]>([]);
  readonly columns = input(3);
  readonly emptyText = input('Not recorded.');
  readonly rawLabel = input('As recorded (engine document)');
  readonly testId = input<string | null>(null);

  readonly copied = signal(false);
  readonly parsed = computed(() => {
    const d = this.doc();
    if (typeof d === 'string') {
      try {
        return JSON.parse(d) as unknown;
      } catch {
        return d;
      }
    }
    return d;
  });
  readonly hasDoc = computed(() => {
    const d = this.parsed();
    return d !== null && d !== undefined && d !== '';
  });
  readonly facts = computed<RkFact[]>(() => docFacts(this.parsed(), this.fields()));
  readonly text = computed(() => prettyJson(this.parsed()));

  copy(): void {
    void navigator.clipboard?.writeText(this.text()).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    });
  }
}
