import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { ErrorJump } from './bar-jump';
import type { OutputSource } from './plot-sources';
import type { RevisionReader, RevisionSide } from './revision-compare';
import { RevisionComparePaneComponent } from './revision-compare-pane.component';
import { SourceIdentityPanelComponent } from './source-identity-panel.component';
import type { SourceIdentity } from './source-identity';

type Location = { line: number; column: number };

export interface RunDiagnostics {
  current: RevisionSide;
  identity: SourceIdentity;
  outputs: readonly OutputSource[];
  error: ErrorJump | null;
}
@Component({
  selector: 'app-pine-diagnostics',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SourceIdentityPanelComponent, RevisionComparePaneComponent],
  template: `
    <div class="actions" role="group" aria-label="Pine diagnostics">
      <button type="button" [attr.aria-pressed]="mode() === 'series'" (click)="showSeries(null)"
        >Script details</button
      >
      <button type="button" [attr.aria-pressed]="mode() === 'source'" (click)="showSource(null)"
        >Run source</button
      >
      @if (reader()) {
        <button type="button" [attr.aria-pressed]="mode() === 'compare'" (click)="compare()"
          >Compare revisions</button
        >
      } @else {
        <span>No accessible version history for this script.</span>
      }
    </div>
    @if (mode() === 'compare' && reader()) {
      <app-pine-revision-compare
        [reader]="reader()"
        [current]="current()"
        [timezone]="timezone()"
      />
    } @else if (mode() === 'source') {
      <section aria-label="Run source" class="source">
        <div class="actions">
          <strong>{{ identity().name }}</strong>
          <span>Read only</span>
          @if (outputs().length) {
            <select
              aria-label="Output series"
              [value]="focused()?.seriesKey ?? ''"
              (change)="pickSeries($any($event.target).value)"
            >
              <option value="">Select output</option>
              @for (o of outputs(); track o.seriesKey) {
                <option [value]="o.seriesKey" [selected]="focused()?.seriesKey === o.seriesKey"
                  >{{ o.title }} · {{ o.seriesKey }}</option
                >
              }
            </select>
          }
          @if (focused(); as selected) {
            <button type="button" (click)="showSeries(selected.seriesKey)">Show series</button>
            @if (selected.sourceNote) {
              <span role="status">{{ selected.sourceNote }}</span>
            }
          }
          @if (at(); as pos) {
            <span>Line {{ pos.line }}, column {{ pos.column }}</span>
          }
        </div>
        @if (excerpt(); as code) {
          <pre
            #source
            tabindex="0"
            aria-label="Script source, read only">{{ code.before }}<mark #line>{{ code.line }}</mark>{{ code.after }}</pre>
        } @else {
          <p role="status">{{
            current().source === null
              ? 'The engine ran a stored script and did not return its source.'
              : 'This location is outside the source held for the run.'
          }}</p>
        }
      </section>
    } @else {
      <app-pine-source-identity
        [identity]="identity()"
        [outputs]="outputs()"
        [error]="error()"
        [timezone]="timezone()"
        [selected]="focused()?.seriesKey ?? null"
        (seriesFocus)="showSeries($event)"
        (barJump)="barJump.emit($event)"
        (lineJump)="showSource($event)"
      />
    }
  `,
  styles: `
    :host,
    .source {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      overflow: auto;
      font-size: 12px;
      color: var(--tv-ink);
    }
    .actions {
      flex: none;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 8px;
      padding: 4px 8px;
      border-top: 1px solid var(--tv-line);
    }
    button,
    select {
      max-width: 100%;
      color: inherit;
      background: var(--tv-bg);
      font: inherit;
      padding: 3px 6px;
      border: 1px solid var(--tv-line);
      border-radius: 4px;
      cursor: pointer;
    }
    button[aria-pressed='true'],
    button:hover {
      border-color: var(--rk-focus);
    }
    :focus-visible {
      outline: 2px solid var(--rk-focus);
      outline-offset: -2px;
    }
    pre {
      overflow: auto;
      margin: 0;
      padding: 6px 10px;
      line-height: 1.5;
    }
    mark:empty {
      display: none;
    }
    mark {
      color: inherit;
      background: transparent;
      outline: 2px solid var(--rk-focus);
    }
    strong {
      overflow-wrap: anywhere;
    }
    p {
      margin: 4px 8px;
    }
  `,
})
export class PineDiagnosticsComponent {
  readonly identity = input.required<SourceIdentity>();
  readonly outputs = input.required<readonly OutputSource[]>();
  readonly error = input<ErrorJump | null>(null);
  readonly timezone = input('UTC');
  readonly current = input.required<RevisionSide>();
  readonly reader = input<RevisionReader | null>(null);
  readonly pick = input<{ key: string; seriesKey: string } | null>(null);
  readonly barJump = output<number>();

  private readonly injector = inject(Injector);
  private readonly root = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly source = viewChild<ElementRef<HTMLElement>>('source');
  private readonly line = viewChild<ElementRef<HTMLElement>>('line');
  protected readonly mode = signal<'series' | 'source' | 'compare'>('series');
  private readonly key = signal<string | null>(null);
  private readonly location = signal<Location | null>(null);
  readonly focused = computed(() => this.outputs().find((o) => o.seriesKey === this.key()) ?? null);
  protected readonly at = computed(() =>
    this.key() ? (this.focused()?.source ?? null) : this.location(),
  );

  constructor() {
    effect(() => {
      const pick = this.pick();
      untracked(() => {
        if (pick) this.pickSeries(pick.seriesKey);
        else this.showSeries(null);
      });
    });
  }

  // Use only the run's own text. Keep the DOM bounded even for long sources.
  protected readonly excerpt = computed(() => {
    const text = this.current().source;
    if (text === null) return null;
    const at = this.at();
    if (!at) return { before: text, line: '', after: '' };
    const lines = text.split(/\r\n?|\n/);
    const line = lines[at.line - 1];
    if (line === undefined || at.column > line.length + 1) return null;
    return {
      before: at.line > 1 ? lines.slice(0, at.line - 1).join('\n') + '\n' : '',
      line,
      after: at.line < lines.length ? '\n' + lines.slice(at.line).join('\n') : '',
    };
  });

  protected compare(): void {
    this.key.set(null);
    this.mode.set('compare');
  }

  protected showSeries(key: string | null): void {
    this.key.set(key);
    this.mode.set('series');
    if (key)
      afterNextRender(
        () => {
          const el = this.root.nativeElement.querySelector<HTMLElement>('button[data-selected]');
          el?.focus({ preventScroll: true });
          el?.scrollIntoView({ block: 'nearest' });
        },
        { injector: this.injector },
      );
  }

  protected pickSeries(key: string): void {
    this.showSource(null, key || null);
  }

  protected showSource(at: Location | null, key: string | null = null): void {
    const series =
      at && this.outputs().find((o) => o.source?.line === at.line && o.source.column === at.column);
    this.key.set(key ?? series?.seriesKey ?? null);
    this.location.set(at);
    this.mode.set('source');
    afterNextRender(
      () => {
        const el = this.source()?.nativeElement;
        el?.focus({ preventScroll: true });
        if (this.at())
          this.line()?.nativeElement.scrollIntoView({ block: 'center', inline: 'nearest' });
        else if (el) el.scrollTop = 0;
      },
      { injector: this.injector },
    );
  }
}
