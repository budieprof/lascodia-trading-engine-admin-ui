import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { INTEL, riRef } from '../../model/ri-links';
import { identityKeyList } from '../../model/ri-view-memory';

/**
 * A record's identity keys as chips: a key that names a record the console shows (`study:7`, `backtest:123`) links to
 * it; every key also searches the research memory (`findings?q=<key>`). Inline styles (used on several pages).
 */
@Component({
  selector: 'app-ri-identity-keys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @for (k of list(); track k) {
      <span class="key">
        <a
          class="q"
          [routerLink]="findings"
          [queryParams]="{ q: k }"
          [attr.aria-label]="'Search memory for ' + k"
          ><code>{{ k }}</code></a
        >
        @if (recordRoute(k); as r) {
          <a class="open" [routerLink]="r" [attr.aria-label]="'Open ' + k">open</a>
        }
      </span>
    } @empty {
      <span class="none">{{ emptyText() }}</span>
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
        min-width: 0;
      }
      .key {
        display: inline-flex;
        align-items: baseline;
        gap: 4px;
        padding: 0 6px;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline, rgba(0, 0, 0, 0.12));
        background: var(--rk-surface-sunken, transparent);
        font-size: 11.5px;
        max-width: 100%;
        overflow-wrap: anywhere;
      }
      code {
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
      }
      a {
        color: var(--accent);
        text-decoration: none;
      }
      a:hover {
        text-decoration: underline;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .open {
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .none {
        color: var(--text-secondary);
        font-size: 12px;
      }
    `,
  ],
})
export class RiIdentityKeysComponent {
  readonly keys = input<string | readonly string[] | null | undefined>(null);
  readonly emptyText = input('none');

  readonly findings = [INTEL, 'findings'];
  readonly list = computed(() => identityKeyList(this.keys()));

  /** Only kinds whose identity key unambiguously names a console record (a bare `run:` may be a Studio run). */
  recordRoute(k: string) {
    if (!/^(study|backtest|strategy|finding|question|investigation):\d+$/i.test(k)) return null;
    return riRef(k)?.route ?? null;
  }
}
