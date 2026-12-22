import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { STAGE_LABEL, displayValue, hunkLines } from '../../model/pi-author';
import type { PolicyDiffDto, PolicyInvalidation } from '../../types/pi-author.types';

/**
 * Two revisions of a policy compared by the engine (`GET policies/{id}/diff`): the structural diff by stable node id
 * (a renamed entry keeps its id), the source-only nodes that changed, the line diff, and "which results this change
 * invalidates" — the stages that moved, what must be recomputed, and the saved comparisons it made (or would make) stale.
 */
@Component({
  selector: 'app-pi-policy-diff',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @let d = diff();
    <p class="small" role="status" data-testid="pi-diff-summary">
      v{{ d.from }} → v{{ d.to }}:
      @if (d.diff.sameDocument) {
        <strong>the same policy</strong> (identical canonical hash
        <code>{{ d.toHash.slice(0, 12) }}</code>) — only text the engine does not run differs.
      } @else {
        {{ d.diff.nodes.length }} node change(s), {{ d.diff.sourceOnly.length }} source-only
        change(s), {{ d.diff.hunks.length }} text hunk(s). Hash
        <code>{{ d.fromHash.slice(0, 12) }}</code> → <code>{{ d.toHash.slice(0, 12) }}</code>.
      }
    </p>

    @if (d.diff.invalidation; as inv) {
      <div class="inval" data-testid="pi-diff-invalidation">
        <strong>What this change invalidates</strong>
        <p class="small">
          Stages moved:
          @for (s of inv.changedStages; track s) {
            <span class="pill">{{ stage(s) }}</span>
          } @empty {
            none
          }
        </p>
        <ul class="small">
          @for (r of inv.recompute; track r) {
            <li>{{ r }}</li>
          }
        </ul>
        <p class="small">
          {{
            inv.invalidatesComparisons
              ? 'Saved comparisons of the earlier revision become stale.'
              : 'No saved comparison becomes stale.'
          }}
          {{
            inv.invalidatesCapacity ? 'The capacity report (declared reserves) is recomputed.' : ''
          }}
        </p>
      </div>
    }

    @if (d.invalidated.length || d.affectedSavedComparisons.length) {
      <div class="small" data-testid="pi-diff-comparisons">
        @if (d.invalidated.length) {
          <p>Made stale by these revisions:</p>
          <ul>
            @for (c of d.invalidated; track c.comparisonId) {
              <li>
                <a [routerLink]="['/portfolio-intelligence/comparisons', c.comparisonId]"
                  >Comparison #{{ c.comparisonId }}</a
                >
                (saved from v{{ c.savedFromVersion }}) — {{ c.reason }}
              </li>
            }
          </ul>
        }
        @if (d.affectedSavedComparisons.length) {
          <p>
            Saved comparisons of v{{ d.from }} this change affects:
            @for (id of d.affectedSavedComparisons; track id) {
              <a [routerLink]="['/portfolio-intelligence/comparisons', id]">#{{ id }}</a
              >{{ $last ? '' : ', ' }}
            }
          </p>
        }
      </div>
    }

    @if (d.diff.nodes.length) {
      <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Node changes table">
        <table class="rk-table" data-testid="pi-diff-nodes">
          <caption class="sr-only">
            Changed nodes by stable id
          </caption>
          <thead>
            <tr>
              <th scope="col">Node</th>
              <th scope="col">Change</th>
              <th scope="col">Fields</th>
            </tr>
          </thead>
          <tbody>
            @for (n of d.diff.nodes; track n.id) {
              <tr>
                <td>
                  <code>{{ n.enginePath }}</code> <span class="muted small">{{ n.id }}</span>
                </td>
                <td>{{ n.change }}</td>
                <td>
                  @for (f of n.fields; track f.field) {
                    <div class="small">
                      <code>{{ f.field }}</code>: {{ show(f.from) || '—' }} →
                      {{ show(f.to) || '—' }}
                    </div>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }

    @if (d.diff.sourceOnly.length) {
      <h5>Source-only changes</h5>
      <ul class="small" data-testid="pi-diff-source-only">
        @for (s of d.diff.sourceOnly; track s.id) {
          <li>
            <code>{{ s.enginePath }}</code> {{ s.change }}:
            @if (s.fromText !== null) {
              <del
                ><code>{{ s.fromText }}</code></del
              >
            }
            @if (s.toText !== null) {
              <ins
                ><code>{{ s.toText }}</code></ins
              >
            }
          </li>
        }
      </ul>
    }

    @if (d.diff.hunks.length) {
      <div
        class="scroll"
        tabindex="0"
        role="region"
        aria-label="Line differences"
        data-testid="pi-diff-hunks"
      >
        <table class="diff">
          <caption class="sr-only">
            Line diff v{{
              d.from
            }}
            → v{{
              d.to
            }}
          </caption>
          <thead class="sr-only">
            <tr>
              <th scope="col">v{{ d.from }} line</th>
              <th scope="col">v{{ d.to }} line</th>
              <th scope="col">Change</th>
              <th scope="col">Text</th>
            </tr>
          </thead>
          @for (h of hunks(); track $index) {
            <tbody>
              <tr class="hunk">
                <td colspan="4">
                  &#64;&#64; −{{ h.h.fromLine }},{{ h.h.fromCount }} +{{ h.h.toLine }},{{
                    h.h.toCount
                  }}
                  &#64;&#64;
                </td>
              </tr>
              @for (l of h.lines; track $index) {
                <tr [class]="'l l--' + l.op">
                  <td class="n">{{ l.fromLine ?? '' }}</td>
                  <td class="n">{{ l.toLine ?? '' }}</td>
                  <td class="m">
                    <span aria-hidden="true">{{
                      l.op === 'insert' ? '+' : l.op === 'delete' ? '−' : ' '
                    }}</span>
                    <span class="sr-only">{{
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
      .pill {
        display: inline-block;
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 0 6px;
        margin: 0 2px;
        font-size: 0.75rem;
      }
      .inval {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      .tbl-wrap,
      .scroll {
        overflow-x: auto;
        max-width: 100%;
      }
      .tbl,
      .diff {
        border-collapse: collapse;
        width: 100%;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        border-bottom: 1px solid var(--border);
        padding: 3px 6px;
        text-align: left;
        vertical-align: top;
        overflow-wrap: anywhere;
      }
      .diff td {
        padding: 0 6px;
        font-family: var(--font-mono, monospace);
        white-space: pre;
      }
      .diff .n {
        color: var(--text-secondary);
        text-align: right;
      }
      .l--insert {
        background: color-mix(in srgb, var(--success, #15803d) 14%, transparent);
      }
      .l--delete {
        background: color-mix(in srgb, var(--danger, #b91c1c) 14%, transparent);
      }
      .hunk td {
        color: var(--text-secondary);
      }
      .muted {
        color: var(--text-secondary);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      [tabindex]:focus-visible,
      a:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
    `,
  ],
})
export class PiPolicyDiffComponent {
  readonly diff = input.required<PolicyDiffDto>();
  readonly hunks = computed(() => this.diff().diff.hunks.map((h) => ({ h, lines: hunkLines(h) })));
  readonly show = displayValue;
  stage(s: string): string {
    return STAGE_LABEL[s] ?? s;
  }
}

/** "caps, window" from an invalidation (or "nothing"). */
export function invalidationText(i: PolicyInvalidation | null | undefined): string {
  if (!i || i.changedStages.length === 0) return 'nothing';
  return i.changedStages.map((s) => STAGE_LABEL[s] ?? s).join(', ');
}
