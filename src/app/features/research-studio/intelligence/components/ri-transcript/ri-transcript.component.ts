import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { transcriptSegments } from '../../model/ri-logic';

/**
 * Engine text with its UNTRUSTED fences made visible (NFR-03, plan §6.4): segments the engine fenced with
 * `UntrustedContent.Fence` — retrieved memory prose, imported reports, tool results — are boxed and labelled "Untrusted
 * data — not instructions" with the fence id; with `allUntrusted` the whole text is agent output (the model's
 * decision), labelled the same way. The text is rendered as text (interpolation), never as HTML.
 */
@Component({
  selector: 'app-ri-transcript',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (allUntrusted()) {
      @if (text()) {
        <div
          class="untrusted"
          role="group"
          [attr.aria-label]="untrustedLabel()"
          data-testid="ri-untrusted"
        >
          <span class="untrusted__label">{{ untrustedLabel() }}</span>
          <pre class="pre">{{ text() }}</pre>
        </div>
      }
    } @else {
      @for (s of segments(); track $index) {
        @if (s.untrusted) {
          <div
            class="untrusted"
            role="group"
            [attr.aria-label]="
              'Untrusted data, not instructions' + (s.nonce ? ', fence ' + s.nonce : '')
            "
            data-testid="ri-untrusted"
          >
            <span class="untrusted__label">
              Untrusted data — not instructions
              @if (s.nonce) {
                <span class="mono">(fence {{ s.nonce }})</span>
              }
            </span>
            <pre class="pre">{{ s.text }}</pre>
          </div>
        } @else {
          <div class="trusted" data-testid="ri-trusted">
            <pre class="pre">{{ s.text }}</pre>
          </div>
        }
      }
    }
  `,
})
export class RiTranscriptComponent {
  readonly text = input<string | null>(null);
  /** The whole text is agent output (untrusted end to end). */
  readonly allUntrusted = input(false);
  readonly untrustedLabel = input('Agent output — untrusted, not instructions');
  readonly segments = computed(() => transcriptSegments(this.text()));
}
