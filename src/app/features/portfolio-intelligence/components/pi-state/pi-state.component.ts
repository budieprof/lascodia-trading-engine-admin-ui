import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { RkSkeletonComponent, RkStateComponent } from '@shared/components/research-kit';

/** Any PI read state (`PiState<T>` or a Studio `PanelState<T>`): only `status` and `message` are read. */
export interface PiStateLike {
  readonly status: string;
  readonly message: string | null;
}

/**
 * The ONE state path of the PI area (research kit §9, PI brief E1): every non-ready read renders through here so the
 * area has one vocabulary —
 *  - loading     → `rk-skeleton` in the shape of what comes (`shape`), inside `rs-panel-loading`;
 *  - unavailable → "Not available yet" (an engine build that does not serve the route — a plain 404), dashed, re-probed
 *                  by the page; keeps the page's own test id (`unavailableTestId`, e.g. `pi-props-unavailable`);
 *  - notFound    → "Hidden from you or does not exist" (`-14` answers the same for both, on purpose), with a link back
 *                  to the nearest parent when the page gives one (projected content);
 *  - empty / error / forbidden / disabled → `rk-state` (its `rs-panel-*` test ids).
 * idle / ready render nothing. Inline styles: used by account and organisation pages, read in specs that do not
 * resolve `styleUrls`.
 */
@Component({
  selector: 'app-pi-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkSkeletonComponent, RkStateComponent],
  styles: `
    :host {
      display: block;
    }
    :host(:empty) {
      display: none;
    }
    .na {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      padding: 10px 14px;
      border: 1px dashed var(--rk-hairline-strong, var(--border));
      border-radius: var(--rk-radius, 10px);
      color: var(--text-secondary);
      font-size: 12.5px;
      line-height: 1.45;
    }
    .na strong {
      display: block;
      color: var(--text-primary);
      font-size: 13px;
    }
    .glyph {
      font-size: 14px;
      line-height: 1.2;
    }
  `,
  template: `
    @switch (kind()) {
      @case ('loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton [shape]="shape()" [count]="count()" [label]="loadingLabel()" />
        </div>
      }
      @case ('unavailable') {
        <div class="na" role="status" [attr.data-testid]="unavailableTestId()">
          <span class="glyph" aria-hidden="true">◌</span>
          <div>
            <strong>Not available yet</strong>
            {{ unavailableText() ?? state()?.message }}
          </div>
        </div>
      }
      @case ('notFound') {
        <rk-state
          status="notFound"
          title="Hidden from you or does not exist"
          [message]="state()?.message ?? null"
          (retry)="retry.emit()"
        >
          <ng-content />
        </rk-state>
      }
      @case ('other') {
        <rk-state
          [panel]="state() ?? null"
          [emptyText]="emptyText()"
          [permission]="permission()"
          [why]="why()"
          [compact]="compact()"
          (retry)="retry.emit()"
        />
      }
    }
  `,
})
export class PiStateComponent {
  readonly state = input<PiStateLike | null | undefined>(null);
  readonly shape = input<'kpis' | 'facts' | 'table' | 'chart'>('table');
  readonly count = input(6);
  readonly loadingLabel = input('Loading…');
  readonly emptyText = input<string | null>(null);
  readonly unavailableTestId = input<string | null>(null);
  /**
   * The page's own "not served yet" sentence. `piFailure` always carries the PI-2 comparisons wording, which is wrong on
   * every other page — give the page's words here (default: the state's message).
   */
  readonly unavailableText = input<string | null>(null);
  /** The permission key a refusal names (noPermission / forbidden). */
  readonly permission = input<string | null>(null);
  readonly why = input<string | null>(null);
  readonly compact = input(false);
  readonly retry = output<void>();

  readonly kind = computed<'none' | 'loading' | 'unavailable' | 'notFound' | 'other'>(() => {
    const s = this.state()?.status;
    if (!s || s === 'idle' || s === 'ready') return 'none';
    if (s === 'loading') return 'loading';
    if (s === 'unavailable') return 'unavailable';
    if (s === 'notFound') return 'notFound';
    return 'other';
  });
}
