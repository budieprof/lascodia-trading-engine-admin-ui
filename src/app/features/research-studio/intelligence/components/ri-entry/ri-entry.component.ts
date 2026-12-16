import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { evidenceLabel, evidenceTone, isRouteMissing, linkTarget } from '../../model/ri-logic';
import { RiMemoryApiService } from '../../services/ri-api.service';
import type { LinkKind, ResearchLink, ResearchSearchHit } from '../../types/ri.types';

/**
 * An entry point into Research Intelligence from another page (a Studio study, a backtest, a strategy's provenance):
 * what the research memory records about one identity key (`study:7`, `backtest:123`) — `GET search?q=<key>` (identity
 * matches first, contradictions always shown) and, with `linkKind` + `linkId`, the explicit links (`GET links`).
 * Shown only to people holding `intel.read`; nothing is requested without it. Compact: it sits beside other content.
 */
@Component({
  selector: 'app-ri-entry',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent],
  // Inline (no styleUrls): this component is embedded in other features' pages, whose specs do not resolve resources.
  styles: [
    `
      :host {
        display: block;
        font-size: 0.875rem;
      }
      .panel {
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 10px 12px;
        margin: 10px 0;
      }
      .panel__head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      h3 {
        font-size: 1rem;
        margin: 0 0 6px;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.78rem;
      }
      .pill {
        display: inline-block;
        border: 1px solid currentColor;
        border-radius: 999px;
        padding: 0 8px;
        font-size: 0.72rem;
        line-height: 1.55;
        white-space: nowrap;
      }
      .tone-ok {
        color: var(--profit, #1a7f37);
      }
      .tone-warn {
        color: var(--warning, #9a5b00);
      }
      .tone-bad {
        color: var(--loss, #c62828);
      }
      .tone-muted {
        color: var(--text-secondary);
      }
      .tone-info {
        color: var(--accent, #2563eb);
      }
      .notice {
        border: 1px solid var(--warning, #9a5b00);
        border-radius: 6px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      a:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
      .hits {
        list-style: none;
        padding: 0;
        margin: 4px 0;
        display: grid;
        gap: 4px;
      }
      .hits li {
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    @if (allowed()) {
      <section class="panel" [attr.aria-labelledby]="headingId" data-testid="ri-entry">
        <div class="panel__head">
          <h3 [id]="headingId">{{ title() }}</h3>
          <a
            class="small"
            [routerLink]="['/research-studio/intelligence/findings']"
            [queryParams]="{ q: key() }"
            data-testid="ri-entry-all"
            >All in Research Intelligence →</a
          >
        </div>
        @if (pending()) {
          <p class="muted small" role="status" data-testid="ri-entry-pending">
            Research memory search is not available on this engine yet (waits on engine feat/ri-a2).
          </p>
        } @else {
          <app-rs-panel-state
            [state]="state()"
            emptyText="No research recorded about this yet."
            loadingText="Looking up research…"
            (retry)="load()"
          />
          @if (hits().length) {
            <ul class="hits" data-testid="ri-entry-hits">
              @for (h of hits(); track h.kind + h.id) {
                <li [attr.data-testid]="'ri-entry-hit-' + h.kind + '-' + h.id">
                  @if (route(h); as r) {
                    <a [routerLink]="r">{{ kindLabel(h.kind) }} #{{ h.id }}</a>
                  } @else {
                    <span>{{ kindLabel(h.kind) }} #{{ h.id }}</span>
                  }
                  — {{ h.title }}
                  @if (h.evidenceState) {
                    <span class="pill" [class]="'pill tone-' + evidenceTone(h.evidenceState)">{{
                      evidenceLabel(h.evidenceState)
                    }}</span>
                  }
                  @if (h.match === 'contradicts') {
                    <span class="pill tone-bad">contradicts</span>
                  }
                </li>
              }
            </ul>
          }
          @if (links().length) {
            <p class="small muted" data-testid="ri-entry-links">
              Linked:
              @for (l of links(); track l.id) {
                @let t = otherEnd(l);
                @if (t.route) {
                  <a [routerLink]="t.route">{{ t.text }}</a> ({{ l.relation }})
                } @else {
                  {{ t.text }} ({{ l.relation }})
                }
                @if (!$last) {
                  ,
                }
              }
            </p>
          }
        }
      </section>
    }
  `,
})
export class RiEntryComponent {
  private readonly api = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);

  /** Identity key the memory stores (`study:7`, `backtest:123`, `dataset:eurusd/h1`). */
  readonly key = input.required<string>();
  readonly title = input('Research about this');
  readonly linkKind = input<LinkKind | null>(null);
  readonly linkId = input<number | null>(null);

  readonly headingId = `ri-entry-${Math.random().toString(36).slice(2, 9)}`;
  readonly allowed = computed(() => this.auth.hasPermission('intel.read'));
  readonly state = signal<PanelState<ResearchSearchHit[]>>(IDLE);
  readonly hits = computed(() =>
    this.state().status === 'ready' ? (this.state().data ?? []) : [],
  );
  readonly links = signal<ResearchLink[]>([]);
  readonly pending = signal(false);

  readonly evidenceLabel = evidenceLabel;
  readonly evidenceTone = evidenceTone;

  private subs: Subscription[] = [];

  constructor() {
    effect(() => {
      const key = this.key();
      this.linkKind();
      this.linkId();
      if (!this.allowed() || !key) return;
      untracked(() => this.load());
    });
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  load(): void {
    this.cancel();
    this.pending.set(false);
    this.state.set(LOADING);
    this.links.set([]);
    this.subs.push(
      this.api.search(this.key(), 10).subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The research memory could not be searched.');
          this.state.set(
            s.status === 'ready' || s.status === 'empty'
              ? {
                  status: (r.data?.hits ?? []).length ? 'ready' : 'empty',
                  data: r.data?.hits ?? [],
                  message: null,
                }
              : { ...s, data: null },
          );
        },
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.pending.set(true);
            this.state.set(IDLE);
            return;
          }
          this.state.set(
            failureState<ResearchSearchHit[]>(e, 'The research memory could not be searched.'),
          );
        },
      }),
    );
    const kind = this.linkKind();
    const id = this.linkId();
    if (kind && id) {
      this.subs.push(
        this.api.links(kind, id).subscribe({
          // Links are a supplement: a failed read leaves them out (the search above has its own state).
          next: (r) => this.links.set(r.status ? (r.data ?? []) : []),
          error: () => this.links.set([]),
        }),
      );
    }
  }

  route(h: ResearchSearchHit): (string | number)[] | null {
    return linkTarget(h.kind, h.id).route;
  }

  kindLabel(kind: string): string {
    return kind ? kind[0].toUpperCase() + kind.slice(1) : kind;
  }

  /** The end of a link that is not this page's subject. */
  otherEnd(l: ResearchLink): { text: string; route: (string | number)[] | null } {
    const kind = this.linkKind();
    const id = this.linkId();
    const self = l.fromKind === kind && l.fromId === id;
    return self ? linkTarget(l.toKind, l.toId) : linkTarget(l.fromKind, l.fromId);
  }

  private cancel(): void {
    for (const s of this.subs.splice(0)) s.unsubscribe();
  }
}
