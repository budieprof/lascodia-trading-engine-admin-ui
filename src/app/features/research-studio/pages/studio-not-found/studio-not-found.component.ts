import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import {
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
} from '@shared/components/research-kit';

/** The Studio's own pages, for the "did you mean" line and the page list (path → what it is). */
export const STUDIO_PAGES: readonly {
  path: string;
  label: string;
  what: string;
  words: readonly string[];
}[] = [
  {
    path: '/research-studio',
    label: 'Studies',
    what: 'every study you can see, with its editor, runs and history',
    words: ['studies', 'study', 'list'],
  },
  {
    path: '/research-studio/bindings',
    label: 'Model bindings',
    what: 'which models strategies read on Paper and Live',
    words: ['bindings', 'binding', 'deploy', 'models'],
  },
  {
    path: '/research-studio/governance',
    label: 'Research governance',
    what: 'data-use policy, dataset rules and quarantine review',
    words: ['governance', 'policy', 'quarantine', 'quarantines'],
  },
  {
    path: '/research-studio/ops',
    label: 'Studio operations',
    what: 'platform kill switch, capabilities and notebook isolation',
    words: ['ops', 'operations', 'operation', 'admin'],
  },
  {
    path: '/research-studio/usability',
    label: 'Usability sessions',
    what: 'T16 moderated sessions and their reports',
    words: ['usability', 'sessions', 'session'],
  },
  {
    path: '/research-studio/intelligence',
    label: 'Research Intelligence',
    what: 'the autonomous research programme (briefing, findings, investigations)',
    words: ['intelligence', 'ri', 'research-intelligence', 'findings', 'briefing'],
  },
  {
    path: '/research-studio/lab',
    label: 'Alpha Research Laboratory',
    what: 'investigations of where an effect was lost, calibrations and synthetic sets',
    words: ['lab', 'laboratory', 'alpha-lab', 'investigations', 'calibrations', 'synthetic-sets'],
  },
];

/** The page a mistyped last segment most likely meant (word match). Pure: specs drive it. */
export function suggestPage(path: string): (typeof STUDIO_PAGES)[number] | null {
  const last = (path.split('/').filter(Boolean).pop() ?? '').toLowerCase();
  return STUDIO_PAGES.find((p) => p.words.includes(last)) ?? null;
}

/**
 * Re-review B6: `/research-studio/<anything that is neither a Studio page nor a study id>`. Says what was asked for and
 * where the Studio's pages are. Reads nothing from the engine (the editor used to open here and call `studies/NaN`).
 * Research kit (console UX 2026-12-22): the page shell (eyebrow RESEARCH STUDIO) and the kit's dashed "not here" state;
 * the page list names what each page is for and marks the ones this person may not open (they stay listed — the
 * refusal page explains the key).
 */
@Component({
  selector: 'app-rs-studio-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkPageShellComponent, RkSectionComponent, RkStateComponent],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Research Studio"
      title="No such Research Studio page"
      testId="rs-not-found"
    >
      <!-- 'hidden' is the kit's dashed "nothing here" look without a Retry (nothing was read, so nothing to retry). -->
      <rk-state
        status="hidden"
        title="Nothing lives at this address"
        message="It is neither a Studio page nor a study. A study's address is /research-studio/ followed by its number, for example /research-studio/7."
      >
        <p class="asked">
          Address asked for
          <code data-testid="rs-not-found-path">{{ path() }}</code>
        </p>
      </rk-state>

      @if (suggestion(); as s) {
        <p class="suggest" data-testid="rs-not-found-suggestion">
          Did you mean <a [routerLink]="s.path">{{ s.label }}</a>?
          <span class="what">{{ s.what }}</span>
        </p>
      }

      <rk-section
        title="Research Studio pages"
        [count]="pages.length"
        countNoun="pages"
        [flush]="true"
      >
        <ul class="pages">
          @for (p of pages; track p.path) {
            <li>
              <a [routerLink]="p.path">{{ p.label }}</a>
              <span class="what">{{ p.what }}</span>
              @if (!canOpen(p.path)) {
                <span class="locked">needs a permission you do not have</span>
              }
            </li>
          }
        </ul>
      </rk-section>
    </rk-page-shell>
  `,
  styles: [
    `
      :host {
        display: block;
        padding: 16px;
        max-width: 72rem;
        overflow-wrap: anywhere;
      }
      .asked {
        margin: 2px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
        color: var(--text-primary);
      }
      .suggest {
        margin: 0;
        font-size: 13px;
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
        border-radius: 3px;
      }
      .pages {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .pages li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 2px 10px;
        min-width: 0;
        padding: 7px 14px;
        border-top: 1px solid var(--rk-hairline, var(--border));
        font-size: 13px;
      }
      .pages li:first-child {
        border-top: 0;
      }
      .what {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .locked {
        color: var(--text-tertiary);
        font-size: 11.5px;
      }
    `,
  ],
})
export class StudioNotFoundComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly pages = STUDIO_PAGES;
  /** The address asked for (follows a navigation between two unknown addresses, which reuses this page). */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  readonly path = computed(() => this.url().split(/[?#]/)[0]);
  readonly suggestion = computed(() => suggestPage(this.path()));

  canOpen(path: string): boolean {
    return this.auth.canSeePath(path);
  }
}
