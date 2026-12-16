import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { AuthService } from '@core/auth/auth.service';

import { RiEntryComponent } from '../ri-entry/ri-entry.component';
import { RiPendingComponent } from '../ri-pending/ri-pending.component';

/**
 * The generation source a Research Intelligence handoff stamps (plan FR-21: `GenerationSource = ResearchIntelligence`).
 * The engine's `StrategyGenerationSource` enum on feat/ri does not have the member yet (wave C adds it), and the footprint
 * sends the NAME, so only the string is matched — no numeric value is guessed.
 */
export const RI_GENERATION_SOURCE = 'ResearchIntelligence';

export function isResearchIntelligenceSource(source: string | number | null | undefined): boolean {
  return (
    typeof source === 'string' && source.trim().toLowerCase() === RI_GENERATION_SOURCE.toLowerCase()
  );
}

/**
 * Research provenance on a strategy's creation record, for strategies the RI candidate handoff created. Nothing renders
 * for any other strategy or for a person without `intel.read`. The handoff's own provenance (question, findings,
 * registration hash, holdout evaluation) is published by engine wave C; until then the strategy's evidence backtest is
 * looked up in the research memory (`backtest:{id}`).
 */
@Component({
  selector: 'app-ri-strategy-provenance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RiEntryComponent, RiPendingComponent],
  template: `
    @if (show()) {
      <div data-testid="ri-entry-provenance">
        <h4>Research provenance</h4>
        <app-ri-pending
          title="Provenance not published yet"
          detail="the question, findings, registration hash and holdout evaluation behind this strategy are published by the candidate handoff."
          waitsOn="feat/ri-c"
        />
        @if (backtestId(); as b) {
          <app-ri-entry
            [key]="'backtest:' + b"
            title="Research about its evidence backtest"
            linkKind="Backtest"
            [linkId]="b"
          />
        }
      </div>
    }
  `,
})
export class RiStrategyProvenanceComponent {
  private readonly auth = inject(AuthService);
  readonly generationSource = input<string | number | null>(null);
  readonly backtestId = input<number | null>(null);
  readonly show = computed(
    () =>
      isResearchIntelligenceSource(this.generationSource()) &&
      this.auth.hasPermission('intel.read'),
  );
}
