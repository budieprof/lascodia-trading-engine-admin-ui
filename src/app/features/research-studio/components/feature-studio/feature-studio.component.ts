import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';

/** STUB (W11 foundation) — replaced by the wave's implementation. */
@Component({
  selector: 'app-rs-feature-studio',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="muted">Loading…</p>`,
})
export class FeatureStudioComponent {
  readonly studyId = input(0);
  readonly study = input<ResearchStudyDetail | null>(null);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly edit = output<VisualEdit>();
  /** The server draft changed outside the editor (target-only save, mined-feature copy, accepted proposal). */
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();
}
