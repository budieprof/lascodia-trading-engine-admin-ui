import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { type EvidenceStage, STAGE_INFO } from '../../model/study-status';

/**
 * One label for what a number is evidence of (plan §9 "Status"): preview, historical (development), sealed test,
 * release candidate, shadow, paper, active release, ended. Text and a glyph, never colour alone; the description is
 * the accessible name's detail.
 */
@Component({
  selector: 'app-rs-stage-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    [class]="'chip chip--' + info().tone"
    [title]="info().description"
    [attr.aria-label]="info().label + ': ' + info().description"
    ><span aria-hidden="true">{{ glyph() }}</span> {{ info().label }}</span
  >`,
  styles: [
    `
      .chip {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        font-size: 0.72rem;
        padding: 1px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        white-space: nowrap;
      }
      .chip--neutral {
        color: var(--text-secondary, inherit);
      }
      .chip--info {
        color: var(--accent, #0071e3);
        border-color: var(--accent, #0071e3);
      }
      .chip--caution {
        color: #b45309;
        border-color: #f59e0b;
      }
      .chip--live {
        color: var(--profit);
        border-color: var(--profit);
        font-weight: 600;
      }
      .chip--ended {
        color: var(--text-tertiary);
        border-style: dashed;
      }
    `,
  ],
})
export class StageChipComponent {
  readonly stage = input.required<EvidenceStage>();
  readonly info = computed(() => STAGE_INFO[this.stage()]);
  readonly glyph = computed(() => {
    switch (this.stage()) {
      case 'preview':
        return '◌';
      case 'historical':
        return '◷';
      case 'sealedTest':
        return '🔒';
      case 'releaseCandidate':
        return '◇';
      case 'shadow':
        return '◐';
      case 'paper':
        return '◑';
      case 'activeRelease':
        return '●';
      default:
        return '○';
    }
  });
}
