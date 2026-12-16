import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * "Not available yet": the engine does not publish this contract (a plain 404 on the route, or a wave that has not
 * landed). Names what it waits on, so it is never mistaken for an error or for "nothing here".
 */
@Component({
  selector: 'app-ri-pending',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Inline (no styleUrls): embedded in other features' pages too, whose specs do not resolve resources.
  styles: [
    `
      .notice {
        border: 1px solid var(--warning, #9a5b00);
        border-radius: 6px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.78rem;
      }
    `,
  ],
  template: `
    <div class="notice notice--warn" role="status" data-testid="ri-pending">
      <span>
        <strong>{{ title() }}</strong> — {{ detail() }}
        @if (waitsOn()) {
          <span class="muted small"> Waits on engine {{ waitsOn() }}.</span>
        }
      </span>
    </div>
  `,
})
export class RiPendingComponent {
  readonly title = input('Not available yet');
  readonly detail = input('the engine does not answer this route yet.');
  readonly waitsOn = input<string | null>(null);
}
