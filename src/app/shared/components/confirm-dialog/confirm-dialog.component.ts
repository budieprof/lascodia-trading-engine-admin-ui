import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [ModalA11yDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <!--
        Escape + focus come from appModalA11y. The overlay's own (keydown.escape) never fired:
        focus stayed on the trigger outside the dialog, and keydowns inside it are stopped
        below (so page shortcuts don't fire while typing in projected content).
      -->
      <div class="overlay" role="presentation" (click)="onCancel()">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
          [attr.aria-labelledby]="dialogTitleId"
          [attr.aria-describedby]="dialogBodyId"
          appModalA11y
          (dismiss)="onCancel()"
          (click)="$event.stopPropagation()"
          (keydown)="$event.stopPropagation()"
        >
          <div class="dialog-header">
            <h3 class="dialog-title" [id]="dialogTitleId">{{ title() }}</h3>
          </div>
          <!--
            The body is the one part that scrolls: on a short screen a tall confirmation (a long body, a reason,
            a typed word) keeps its title and its buttons on screen. While it overflows it takes a Tab stop so a
            keyboard can scroll it (and axe's scrollable-region-focusable holds); a short body adds none.
          -->
          <div
            #body
            class="dialog-body"
            data-testid="confirm-dialog-body"
            [id]="dialogBodyId"
            [attr.tabindex]="bodyScrolls() ? 0 : null"
          >
            <p>{{ message() }}</p>
            <ng-content />
          </div>
          <div class="dialog-actions">
            <!-- Focus starts on Cancel: Enter must never confirm a live-console action by default. -->
            <button
              type="button"
              class="btn btn-secondary"
              (click)="onCancel()"
              [disabled]="loading()"
              data-autofocus
            >
              {{ cancelLabel() }}
            </button>
            <button
              type="button"
              class="btn"
              [class.btn-destructive]="confirmVariant() === 'destructive'"
              [class.btn-primary]="confirmVariant() === 'primary'"
              (click)="onConfirm()"
              [disabled]="loading() || latched() || confirmDisabled()"
              [attr.data-testid]="confirmTestId()"
            >
              @if (loading()) {
                <span class="spinner" aria-label="Loading"></span>
              } @else {
                {{ confirmLabel() }}
              }
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .overlay {
        position: fixed;
        inset: 0;
        box-sizing: border-box;
        /* Keeps the dialog off the screen edges, and bounds its height (max-height: 100% below). */
        padding: var(--space-4);
        background: rgba(0, 0, 0, 0.4);
        backdrop-filter: blur(8px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
        animation: fadeIn 0.15s ease;
      }

      .dialog {
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg);
        width: 100%;
        max-width: 420px;
        /*
         * Never taller than the screen: a column whose header and actions keep their size while the body
         * shrinks and scrolls. Without this, a confirmation taller than the viewport was centred past both
         * edges of the fixed overlay — its title and its Confirm button out of reach, with nothing to scroll.
         */
        box-sizing: border-box;
        max-height: 100%;
        display: flex;
        flex-direction: column;
        animation: scaleIn 0.2s ease-out;
      }

      .dialog-header,
      .dialog-actions {
        flex: none;
      }

      .dialog-header {
        padding: var(--space-5) var(--space-6) 0;
      }

      .dialog-title {
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
        color: var(--text-primary);
        margin: 0;
      }

      .dialog-body {
        padding: var(--space-3) var(--space-6);
        flex: 1 1 auto;
        /* A flex item will not shrink below its content without this, so it would never scroll. */
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      .dialog-body:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
      }

      .dialog-body p {
        font-size: var(--text-base);
        color: var(--text-secondary);
        margin: 0;
        line-height: 1.5;
      }

      .dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-3);
        padding: var(--space-4) var(--space-6) var(--space-5);
      }

      .btn {
        height: 36px;
        padding: 0 var(--space-5);
        border: none;
        border-radius: var(--radius-full);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        font-family: inherit;
        cursor: pointer;
        transition: all 0.15s ease;
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 80px;
      }

      .btn:active:not(:disabled) {
        transform: scale(0.97);
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .btn-secondary {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .btn-secondary:hover:not(:disabled) {
        background: var(--bg-tertiary);
        opacity: 0.8;
      }

      .btn-primary {
        background: var(--accent);
        color: white;
      }
      .btn-primary:hover:not(:disabled) {
        background: var(--accent-hover);
      }

      .btn-destructive {
        background: var(--loss);
        color: white;
      }
      .btn-destructive:hover:not(:disabled) {
        opacity: 0.9;
      }

      .spinner {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.3);
        border-top-color: white;
        border-radius: 50%;
        animation: spin 0.6s linear infinite;
      }

      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @keyframes fadeIn {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }
      @keyframes scaleIn {
        from {
          transform: scale(0.96);
          opacity: 0;
        }
        to {
          transform: scale(1);
          opacity: 1;
        }
      }
    `,
  ],
})
export class ConfirmDialogComponent {
  private static nextId = 0;

  readonly dialogTitleId = `confirm-dialog-title-${ConfirmDialogComponent.nextId++}`;
  readonly dialogBodyId = `confirm-dialog-body-${ConfirmDialogComponent.nextId++}`;

  open = input(false);
  title = input('Confirm Action');
  message = input('Are you sure?');
  confirmLabel = input('Confirm');
  /** The safe button's words (e.g. "Keep running" when the action itself is a cancel). */
  cancelLabel = input('Cancel');
  confirmVariant = input<'primary' | 'destructive'>('primary');
  loading = input(false);
  /**
   * The caller cannot accept a confirmation yet (e.g. a quota it must read first is loading, full or unreadable); the
   * reason belongs in the projected body.
   */
  confirmDisabled = input(false);
  /** A test id on the confirm button (research kit v3; specs click it). */
  confirmTestId = input<string | null>(null);

  confirm = output<void>();
  cancelled = output<void>();

  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  /** The body is taller than the room it has, so it scrolls (and takes a Tab stop). */
  protected readonly bodyScrolls = signal(false);

  /**
   * Set by the first confirm and held until the dialog closes or reopens, or the caller's action
   * settles (`loading` true → false, so a failed action can be retried). A double click, or a
   * click while `loading` is up, used to emit twice — two kill-switch toggles, two flattens.
   * A caller that never raises `loading` gets the latch for {@link LATCH_FALLBACK_MS}.
   */
  protected readonly latched = signal(false);
  static readonly LATCH_FALLBACK_MS = 1500;
  private latchTimer: ReturnType<typeof setTimeout> | null = null;
  private sawLoading = false;

  constructor() {
    // Opening or closing starts a fresh confirmation.
    effect(() => {
      this.open();
      untracked(() => this.release());
    });
    // The caller's action settled: allow another attempt (e.g. after an error kept it open).
    effect(() => {
      const loading = this.loading();
      untracked(() => {
        if (loading) {
          this.sawLoading = true;
          this.clearTimer();
        } else if (this.sawLoading) {
          this.release();
        }
      });
    });
    this.watchBodyOverflow();
  }

  /**
   * Re-measures whether the body overflows when it or anything in it changes size (the screen, a validation line, an
   * engine error) or its content changes. No observers where the platform lacks them (jsdom, old browsers): the
   * body still scrolls, it just takes no Tab stop.
   */
  private watchBodyOverflow(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const el = this.body()?.nativeElement;
      this.bodyScrolls.set(!!el && el.scrollHeight > el.clientHeight + 1);
    };
    const resize = new ResizeObserver(measure);
    const mutation =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            observe();
            measure();
          });
    let watched: HTMLElement | null = null;
    const observe = () => {
      resize.disconnect();
      const el = watched;
      if (!el) return;
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
    };
    effect(() => {
      const el = this.body()?.nativeElement ?? null;
      untracked(() => {
        if (el === watched) return;
        watched = el;
        mutation?.disconnect();
        observe();
        if (el) mutation?.observe(el, { childList: true, subtree: true, characterData: true });
        measure();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      resize.disconnect();
      mutation?.disconnect();
    });
  }

  onConfirm() {
    if (this.loading() || this.latched() || this.confirmDisabled()) return;
    this.latched.set(true);
    this.latchTimer = setTimeout(() => {
      // Only for callers that never raised `loading` for this confirmation.
      if (!this.sawLoading) this.release();
    }, ConfirmDialogComponent.LATCH_FALLBACK_MS);
    this.confirm.emit();
  }

  private release(): void {
    this.clearTimer();
    this.sawLoading = false;
    this.latched.set(false);
  }

  private clearTimer(): void {
    if (this.latchTimer !== null) {
      clearTimeout(this.latchTimer);
      this.latchTimer = null;
    }
  }

  onCancel() {
    // Escape and the backdrop must not abandon an action that is already in flight — the
    // Cancel button is disabled for the same reason.
    if (this.loading()) return;
    this.cancelled.emit();
  }
}
