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

import {
  RkChipComponent,
  RkSectionComponent,
  RkStateComponent,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { linkTarget } from '../../model/ri-logic';
import { riLabel, riState } from '../../model/ri-states';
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
  imports: [RouterLink, RkChipComponent, RkSectionComponent, RkStateComponent],
  // Inline (no styleUrls): this component is embedded in other features' pages, whose specs do not resolve resources.
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
        margin: 10px 0;
      }
      .all {
        font-size: 12px;
        color: var(--accent);
        text-decoration: none;
      }
      .all:hover {
        text-decoration: underline;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .hits {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
      }
      .hits li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        padding: 5px 0;
        border-top: 1px solid var(--rk-hairline, var(--border));
        overflow-wrap: anywhere;
        min-width: 0;
      }
      .hits li:first-child {
        border-top: 0;
      }
      .rec {
        font-weight: 600;
        color: var(--accent);
        text-decoration: none;
        white-space: nowrap;
      }
      .rec:hover {
        text-decoration: underline;
      }
      .t {
        flex: 1 1 220px;
        min-width: 0;
      }
      .via {
        font-size: 12px;
        color: var(--text-secondary);
      }
      code {
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
      }
      .links {
        margin: 8px 0 0;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .links .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }
      .links a {
        color: var(--accent);
      }
      .note {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (allowed()) {
      <rk-section
        [title]="title()"
        [count]="hits().length || null"
        countNoun="records"
        testId="ri-entry"
      >
        <a
          rkToolbar
          class="all"
          [routerLink]="['/research-studio/intelligence/findings']"
          [queryParams]="{ q: key() }"
          data-testid="ri-entry-all"
          >Open in Research Intelligence →</a
        >
        @if (state().status === 'loading') {
          <rk-state
            [panel]="state()"
            [compact]="true"
            message="Looking up research…"
          />
        } @else {
          <rk-state
            [panel]="state()"
            [compact]="true"
            [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
            emptyText="No research recorded about this yet."
            (retry)="load()"
          />
        }
        @if (hits().length) {
          <ul class="hits" data-testid="ri-entry-hits">
            @for (h of hits(); track h.kind + h.id) {
              <li [attr.data-testid]="'ri-entry-hit-' + h.kind + '-' + h.id">
                @if (route(h); as r) {
                  <a class="rec" [routerLink]="r">{{ kindLabel(h.kind) }} #{{ h.id }}</a>
                } @else {
                  <span class="rec">{{ kindLabel(h.kind) }} #{{ h.id }}</span>
                }
                <span class="t">{{ h.title }}</span>
                @if (h.evidenceState) {
                  <rk-chip [state]="evidence(h.evidenceState)" size="sm" />
                }
                <rk-chip [state]="matchState(h.match)" size="sm" />
                @if (h.sealed) {
                  <rk-chip tone="warn" label="Sealed (intel.admin only)" size="sm" />
                }
                @if (h.via || h.matchedKeys.length) {
                  <span class="via">
                    @if (h.via) {
                      via {{ h.via }}
                    }
                    @for (k of h.matchedKeys; track k) {
                      <code>{{ k }}</code>
                    }
                  </span>
                }
              </li>
            }
          </ul>
        }
        @if (links().length) {
          <p class="links" data-testid="ri-entry-links">
            <span class="k">Linked</span>
            @for (l of links(); track l.id) {
              @let t = otherEnd(l);
              <span>
                @if (t.route) {
                  <a [routerLink]="t.route">{{ t.text }}</a>
                } @else {
                  {{ t.text }}
                }
                ({{ relationLabel(l.relation) }})
              </span>
            }
          </p>
        }
        @if (note(); as n) {
          <p class="note">{{ n }}</p>
        }
      </rk-section>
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
  /** The engine's own note on how it searched ("Identity and full-text matches only."). */
  readonly note = signal<string | null>(null);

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
    this.state.set(LOADING);
    this.links.set([]);
    this.note.set(null);
    this.subs.push(
      this.api.search(this.key(), 10).subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The research memory could not be searched.');
          this.note.set(r.status && r.data?.note ? r.data.note : null);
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

  evidence(state: string): RkState {
    return riState('evidence', state);
  }

  /** How the hit matched: identity / linked / words, and a contradiction always flagged. */
  matchState(match: string): RkState {
    switch (match) {
      case 'identity':
        return { tone: 'info', label: 'Same identity' };
      case 'linked':
        return { tone: 'info', label: 'Linked' };
      case 'contradicts':
        return { tone: 'bad', label: 'contradicts' };
      case 'lexical':
        return { tone: 'neutral', label: 'Matching words' };
      default:
        return { tone: 'neutral', label: match };
    }
  }

  relationLabel(relation: string): string {
    return riLabel('linkRelation', relation).toLowerCase();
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
