import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type { BindingRevision, ResearchBinding } from '../../types/deploy.types';

/** How many bindings the line names before "and N more". */
export const NAMED_BINDINGS = 3;

/** "binding:eurusd-trend (Live rev 1, Paper rev 2)" — one binding as the related line names it. Pure. */
export function bindingPhrase(
  b: Pick<ResearchBinding, 'alias' | 'pineAlias' | 'activePaper' | 'activeLive' | 'isArchived'>,
): string {
  const rev = (r: BindingRevision | null) => (r ? `rev ${r.revisionNumber}` : null);
  const phases = [
    rev(b.activeLive) ? `Live ${rev(b.activeLive)}` : null,
    rev(b.activePaper) ? `Paper ${rev(b.activePaper)}` : null,
  ].filter((x): x is string => !!x);
  const name = b.pineAlias || `binding:${b.alias}`;
  const state = phases.length ? phases.join(', ') : 'nothing effective';
  return `${name} (${state}${b.isArchived ? ', archived' : ''})`;
}

/**
 * The whole sentence for a successful read. Pure: specs drive it. The engine's `strategyId=` list holds the strategy's
 * own bindings AND the organisation's (engine 2026-12-23 made it explicit): each row's `readByStrategy` says whether an
 * alias of this strategy resolves to it (its own binding first, else the organisation's). Whether the script calls the
 * alias at all is the alias check's answer, so the line says which bindings APPLY, never that the script reads them.
 */
export function bindingsSummary(rows: readonly ResearchBinding[]): string {
  if (!rows.length) return 'none for this strategy or its organisation';
  // An older engine without `readByStrategy`: the plain list, as before.
  if (!rows.some((r) => r.readByStrategy != null)) {
    const named = rows.slice(0, NAMED_BINDINGS).map(bindingPhrase);
    const more = rows.length - named.length;
    return `${named.join('; ')}${more > 0 ? ` and ${more} more` : ''}`;
  }
  const applies = rows.filter((r) => r.readByStrategy);
  const overridden = rows.length - applies.length;
  const named = applies
    .slice(0, NAMED_BINDINGS)
    .map((b) => `${bindingPhrase(b)} — ${b.isOrganisationScope ? 'organisation' : 'its own'}`);
  const more = applies.length - named.length;
  const head = named.length ? named.join('; ') : 'none applies';
  return (
    `${head}${more > 0 ? ` and ${more} more` : ''}` +
    (overridden > 0
      ? ` · ${overridden} organisation binding${overridden === 1 ? '' : 's'} overridden by its own`
      : '')
  );
}

/**
 * Strategy detail → the model bindings that apply to it (console UX 2026-12-22, brief §7; organisation scope explicit
 * since engine 2026-12-23): one related-record line, "Model bindings
 * binding:eurusd-trend (Live rev 1) · Open in Model bindings", linking `/research-studio/bindings?strategy=<id>`.
 * Reads the EXISTING `GET research-studio/bindings?strategyId=` once (studio.read only — without it nothing renders and
 * nothing is read). A failure is said as a failure, never as "none"; `-14` / 403 read "hidden from you". Inline styles
 * (host specs do not resolve `styleUrls`).
 */
@Component({
  selector: 'app-rs-strategy-bindings-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <p class="line" data-testid="rs-strategy-bindings">
        <span class="k">Model bindings</span>
        <span
          class="v"
          [class.muted]="state().status !== 'ready'"
          data-testid="rs-strategy-bindings-summary"
          >{{ text() }}</span
        >
        <a
          class="go"
          routerLink="/research-studio/bindings"
          [queryParams]="{ strategy: strategyId() }"
          data-testid="rs-strategy-bindings-link"
          >Open in Model bindings<span class="sr-only"> for strategy {{ strategyId() }}</span> →</a
        >
      </p>
    }
  `,
  styles: [
    `
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
        margin: 4px 0 8px;
        font-size: 12.5px;
        min-width: 0;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .v {
        min-width: 0;
        overflow-wrap: anywhere;
        color: var(--text-primary);
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
      }
      .v.muted {
        font-family: inherit;
        color: var(--text-secondary);
      }
      .go {
        color: var(--accent);
        text-decoration: none;
        white-space: nowrap;
      }
      .go:hover {
        text-decoration: underline;
      }
      .go:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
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
export class StrategyBindingsLinkComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(StudioDeployApiService);

  readonly strategyId = input.required<number>();

  readonly visible = computed(() => this.auth.hasPermission(Permission.StudioRead));
  readonly state = signal<PanelState<ResearchBinding[]>>(LOADING);

  readonly text = computed(() => {
    const s = this.state();
    switch (s.status) {
      case 'ready':
      case 'empty':
        return bindingsSummary(s.data ?? []);
      case 'loading':
      case 'idle':
        return 'checking…';
      case 'forbidden':
      case 'notFound':
        return 'hidden from you';
      case 'disabled':
        return 'not available: switched off by a platform operator';
      default:
        return `could not be read${s.message ? ` (${s.message})` : ''}`;
    }
  });

  constructor() {
    // Re-read when the host moves to another strategy (the page reuses itself across `/strategies/:id`).
    effect((onCleanup) => {
      const id = this.strategyId();
      if (!this.visible()) return;
      const sub = untracked(() => {
        this.state.set(LOADING);
        return this.api.bindings({ strategyId: id }).subscribe({
          next: (res) =>
            this.state.set(envelopeState(res, 'The engine refused the bindings list.')),
          error: (err) => this.state.set(failureState(err, 'The bindings list could not be read.')),
        });
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
}
