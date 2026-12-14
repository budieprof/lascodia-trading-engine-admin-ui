import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  InjectionToken,
  NgZone,
  OnDestroy,
  ViewChild,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';

import type {
  ScriptDiagnostic,
  ScriptDiagnosticFix,
  ScriptRenameEdit,
  ScriptSemantic,
} from '@core/api/scripting.types';
import { ThemeService } from '@core/theme/theme.service';
import type { PineProfileLine } from '@shared/pine-chart/model/pine-outputs.types';
import { PineCatalogService } from '../../services/pine-catalog.service';
import type { PineEditorHandle } from '../../editor/pine-editor-setup';

type PineEditorModule = typeof import('../../editor/pine-editor-setup');

/**
 * Loads the CodeMirror editor chunk. A token so specs can supply a stand-in: the real chunk is
 * only ever fetched when an editor is on screen.
 */
export const PINE_EDITOR_LOADER = new InjectionToken<() => Promise<PineEditorModule>>(
  'PINE_EDITOR_LOADER',
  {
    providedIn: 'root',
    factory: () => () => import('../../editor/pine-editor-setup'),
  },
);

/**
 * The Pine v6 code editor: CodeMirror 6 with the Pine language mode, catalog-driven completion,
 * signature help and hover docs, lint markers for the engine's diagnostics, colour swatches,
 * folding, search/replace and multi-cursor editing.
 *
 * CodeMirror runs outside Angular's zone (its measuring and pointer tracking would otherwise
 * drive change detection on every frame); only edits, cursor moves and Mod-S come back in. If
 * the editor chunk cannot load, a plain textarea keeps the source editable.
 */
@Component({
  selector: 'app-pine-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="pine-editor"
      [class.is-readonly]="readOnly()"
      [style.height]="height()"
      [attr.data-state]="state()"
      (focusin)="revealSelf()"
    >
      <div #host class="pine-editor-host" [hidden]="state() === 'failed'"></div>
      @if (!readOnly() && state() !== 'failed') {
        <!-- Tab indents in the editor (CodeMirror indentWithTab), so say how to leave it. CodeMirror's own
             escape hatch: Esc, then Tab / Shift+Tab moves focus on. Shown while the editor has focus.
             That Esc stops at the host (stopEscape): it must not also close a dialog the editor sits in. -->
        <p class="pine-editor-keys" [id]="keysHintId">
          Tab indents. Press Esc, then Tab, to leave the editor.
        </p>
      }
      @if (state() === 'loading') {
        <div class="pine-editor-loading" aria-live="polite">Loading editor…</div>
      }
      @if (state() === 'failed') {
        <textarea
          class="pine-editor-fallback"
          spellcheck="false"
          [attr.aria-label]="ariaLabel()"
          [attr.placeholder]="placeholder()"
          [readOnly]="readOnly()"
          [value]="value()"
          (input)="value.set($any($event.target).value)"
        ></textarea>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .pine-editor {
        position: relative;
        /* Room for a sticky footer (the strategy dialog's actions) when focusing scrolls it in. */
        scroll-margin: 12px 0 88px;
        border: 1px solid var(--border);
        border-radius: 10px;
        overflow: hidden;
        background: var(--bg-primary);
      }
      .pine-editor-host {
        height: 100%;
      }
      .pine-editor-keys {
        position: absolute;
        right: 8px;
        bottom: 6px;
        margin: 0;
        padding: 2px 8px;
        border-radius: 6px;
        background: var(--bg-secondary);
        color: var(--text-secondary);
        font-size: 11px;
        pointer-events: none;
        opacity: 0;
      }
      .pine-editor:focus-within .pine-editor-keys {
        opacity: 1;
      }
      .pine-editor-loading {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text-tertiary);
        font-size: 12px;
      }
      .pine-editor-fallback {
        width: 100%;
        height: 100%;
        box-sizing: border-box;
        border: none;
        resize: none;
        padding: 8px 12px;
        font-family: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, monospace;
        font-size: 13px;
        line-height: 1.6;
        background: var(--bg-primary);
        color: var(--text-primary);
        outline: none;
        tab-size: 4;
      }
    `,
  ],
})
export class PineEditorComponent implements AfterViewInit, OnDestroy {
  /** The source (two-way). */
  readonly value = model<string>('');
  readonly readOnly = input(false);
  readonly loadCatalog = input(true);
  /** The engine's diagnostics for the current source, shown as lint markers. */
  readonly diagnostics = input<readonly ScriptDiagnostic[]>([]);
  readonly height = input('420px');
  readonly ariaLabel = input('Pine Script editor');
  /** Shown while the editor is empty. */
  readonly placeholder = input<string | null>(null);
  /**
   * The engine's semantic model (PR-I8) and the source it was compiled from: go to definition
   * (F12, Ctrl/Cmd-click), select references (Shift-F12), rename (F2) and hover for the script's
   * own names — while the editor shows exactly that source.
   */
  readonly semantic = input<ScriptSemantic | null>(null);
  readonly semanticSource = input<string | null>(null);
  /**
   * A profiled run's per-line times and the source it ran (PE-I5): heat bars in the gutter beside
   * the script's own lines, shown while the editor holds that source and kept through later edits.
   */
  readonly profile = input<readonly PineProfileLine[]>([]);
  readonly profileSource = input<string | null>(null);

  /** Esc in the editor is CodeMirror's "let Tab leave" key; it must not also close the dialog around it. */
  @HostListener('keydown.escape', ['$event'])
  protected stopEscape(event: Event): void {
    event.stopPropagation();
  }

  private static nextId = 0;
  /** Id of the hint that says how to leave the editor (Tab indents). */
  readonly keysHintId = `pine-editor-keys-${PineEditorComponent.nextId++}`;

  /** 1-based cursor position. */
  readonly cursorChange = output<{ line: number; column: number }>();
  /** Mod-S pressed in the editor. */
  readonly saveRequested = output<void>();
  /** Shift-Alt-F in the editor. */
  readonly formatRequested = output<void>();
  /** F2 on a name of the script: the host asks for the new name and plans the rename. */
  readonly renameRequested = output<{ offset: number; name: string }>();
  /** Go to definition reached a name declared in an imported library. */
  readonly libraryDefinition = output<{
    unit: string;
    line: number;
    column: number;
    name: string;
  }>();
  /** Something the semantic commands could not do, in plain words. */
  readonly notice = output<string>();
  readonly ready = output<void>();

  readonly state = signal<'loading' | 'ready' | 'failed'>('loading');

  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;

  private readonly loader = inject(PINE_EDITOR_LOADER);
  private readonly language = inject(PineCatalogService);
  private readonly theme = inject(ThemeService);
  private readonly zone = inject(NgZone);
  private handle: PineEditorHandle | null = null;
  private destroyed = false;

  constructor() {
    effect(() => {
      const v = this.value();
      untracked(() => this.handle?.setValue(v));
    });
    effect(() => {
      const ro = this.readOnly();
      untracked(() => this.handle?.setReadOnly(ro));
    });
    effect(() => {
      const d = this.diagnostics();
      untracked(() => this.handle?.setDiagnostics(d));
    });
    effect(() => {
      const model = this.semantic();
      const source = this.semanticSource();
      untracked(() => this.handle?.setSemantic(model, source));
    });
    effect(() => {
      const profile = this.profile();
      const source = this.profileSource();
      untracked(() => this.handle?.setProfile(profile, source));
    });
    effect(() => {
      const c = this.loadCatalog() ? this.language.catalog() : null;
      untracked(() => this.handle?.setCatalog(c));
    });
    effect(() => {
      const libs = this.loadCatalog() ? this.language.libraries() : [];
      untracked(() => this.handle?.setLibraries(libs));
    });
    effect(() => {
      const dark = this.theme.theme() === 'dark';
      untracked(() => this.handle?.setDark(dark));
    });
  }

  ngAfterViewInit(): void {
    if (this.loadCatalog()) {
      this.language.ensureLoaded();
      this.language.ensureLibraries();
    }
    this.zone.runOutsideAngular(() => {
      this.loader()
        .then((mod) => {
          if (this.destroyed) return;
          this.handle = mod.createPineEditor(this.host.nativeElement, {
            doc: this.value(),
            readOnly: this.readOnly(),
            dark: this.theme.theme() === 'dark',
            catalog: this.loadCatalog() ? this.language.catalog() : null,
            libraries: this.loadCatalog() ? this.language.libraries() : [],
            ariaLabel: this.ariaLabel(),
            ...(this.readOnly() ? {} : { describedBy: this.keysHintId }),
            ...(this.placeholder() ? { placeholder: this.placeholder()! } : {}),
            onChange: (doc) => this.zone.run(() => this.value.set(doc)),
            onCursor: (line, column) =>
              this.zone.run(() => this.cursorChange.emit({ line, column })),
            onSave: () => this.zone.run(() => this.saveRequested.emit()),
            onFormat: () => this.zone.run(() => this.formatRequested.emit()),
            semantic: {
              onRename: (offset, name) =>
                this.zone.run(() => this.renameRequested.emit({ offset, name })),
              onLibraryDefinition: (d) =>
                this.zone.run(() =>
                  this.libraryDefinition.emit({
                    unit: d.unit,
                    line: d.line,
                    column: d.column,
                    name: d.symbol.name,
                  }),
                ),
              onNotice: (message) => this.zone.run(() => this.notice.emit(message)),
            },
          });
          this.handle.setDiagnostics(this.diagnostics());
          this.handle.setSemantic(this.semantic(), this.semanticSource());
          this.handle.setProfile(this.profile(), this.profileSource());
          this.zone.run(() => {
            this.state.set('ready');
            this.ready.emit();
          });
        })
        .catch(() => this.zone.run(() => this.state.set('failed')));
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.handle?.destroy();
    this.handle = null;
  }

  /**
   * Focusing the editor scrolls all of it into view. CodeMirror only keeps the cursor inside its
   * own box, which may sit partly under a sticky footer (the strategy dialog's actions) — typing
   * on the last lines would then happen out of sight.
   */
  revealSelf(): void {
    const el = this.host?.nativeElement.parentElement;
    // `nearest` with the element's scroll-margin: nothing moves when it is already in view.
    // Instant, not smooth — CodeMirror's own scrolling on the first keystroke would cancel an
    // animation half way.
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Moves the cursor to a 1-based line/column and focuses the editor. */
  revealPosition(line: number, column = 1): void {
    this.handle?.revealPosition(line, column);
  }

  focus(): void {
    this.handle?.focus();
  }

  /**
   * Replaces the document as an edit the operator can undo (Ctrl/Cmd-Z), unlike the `value`
   * binding which treats outside changes as loads. The change flows back out through `value`.
   * Before the editor has loaded, it simply sets the value.
   */
  replaceSource(doc: string): void {
    if (this.handle) this.handle.setValue(doc, true);
    else this.value.set(doc);
  }

  /**
   * Applies one of the engine's quick fixes as an edit the operator can undo (Ctrl/Cmd-Z). Nothing
   * happens on a read-only editor or before the editor has loaded (the lint markers offer the same
   * fixes once it has).
   */
  applyFix(fix: ScriptDiagnosticFix): void {
    if (this.readOnly()) return;
    this.handle?.applyFix(fix);
  }

  /**
   * Applies a rename planned on `source` as one undoable edit. False (nothing changes) when the
   * editor's text is no longer that source, or before the editor has loaded.
   */
  applyRename(source: string, edits: readonly ScriptRenameEdit[]): boolean {
    if (this.readOnly()) return false;
    return this.handle?.applyEdits(source, edits) ?? false;
  }

  /** The editor's selection as offsets [from, to); null when nothing is selected. */
  selection(): { from: number; to: number } | null {
    return this.handle?.getSelection() ?? null;
  }

  /** The live source (the editor's own document, even mid-keystroke). */
  currentValue(): string {
    return this.handle?.getValue() ?? this.value();
  }
}
