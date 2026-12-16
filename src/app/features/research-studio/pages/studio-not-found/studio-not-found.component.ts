import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';

/** The Studio's own pages, for the "did you mean" line (path → what it is). */
const PAGES: readonly { path: string; label: string; words: readonly string[] }[] = [
  { path: '/research-studio', label: 'Studies', words: ['studies', 'study', 'list'] },
  {
    path: '/research-studio/bindings',
    label: 'Model bindings',
    words: ['bindings', 'binding', 'deploy'],
  },
  {
    path: '/research-studio/governance',
    label: 'Research governance',
    words: ['governance', 'policy', 'quarantine'],
  },
  {
    path: '/research-studio/ops',
    label: 'Studio operations',
    words: ['ops', 'operations', 'operation', 'admin'],
  },
  {
    path: '/research-studio/usability',
    label: 'Usability sessions',
    words: ['usability', 'sessions'],
  },
];

/**
 * Re-review B6: `/research-studio/<anything that is neither a Studio page nor a study id>`. Says what was asked for and
 * where the Studio's pages are. Reads nothing from the engine (the editor used to open here and call `studies/NaN`).
 */
@Component({
  selector: 'app-rs-studio-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <section class="nf" data-testid="rs-not-found" aria-labelledby="rs-nf-title">
      <h2 id="rs-nf-title">No such Research Studio page</h2>
      <p>
        <code data-testid="rs-not-found-path">{{ path() }}</code> is neither a Studio page nor a
        study. A study's address is <code>/research-studio/</code> followed by its number (for
        example <code>/research-studio/7</code>).
      </p>
      @if (suggestion(); as s) {
        <p data-testid="rs-not-found-suggestion">
          Did you mean <a [routerLink]="s.path">{{ s.label }}</a>?
        </p>
      }
      <ul>
        @for (p of pages; track p.path) {
          <li>
            <a [routerLink]="p.path">{{ p.label }}</a>
          </li>
        }
      </ul>
    </section>
  `,
  styles: [
    `
      .nf {
        padding: 16px;
        max-width: 60rem;
        overflow-wrap: anywhere;
      }
      h2 {
        font-size: 1.15rem;
        margin: 0 0 8px;
      }
      ul {
        padding-left: 18px;
      }
    `,
  ],
})
export class StudioNotFoundComponent {
  private readonly router = inject(Router);
  readonly pages = PAGES;
  /** The address asked for (follows a navigation between two unknown addresses, which reuses this page). */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  readonly path = computed(() => this.url().split(/[?#]/)[0]);
  readonly suggestion = computed(() => {
    const last = (this.path().split('/').filter(Boolean).pop() ?? '').toLowerCase();
    return PAGES.find((p) => p.words.includes(last)) ?? null;
  });
}
