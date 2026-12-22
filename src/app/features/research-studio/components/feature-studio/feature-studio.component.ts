import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { FeatureDiagnosticsComponent } from '../feature-diagnostics/feature-diagnostics.component';
import { FeatureMetadataComponent } from '../feature-metadata/feature-metadata.component';
import { MinedFeaturesComponent } from '../mined-features/mined-features.component';
import { TargetEditorComponent } from '../target-editor/target-editor.component';
import { InspectionsPanelComponent } from '../inspections-panel/inspections-panel.component';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';

type Section = 'target' | 'diagnostics' | 'metadata' | 'mined' | 'inspections';
const SECTIONS: readonly Section[] = ['target', 'diagnostics', 'metadata', 'mined', 'inspections'];

/**
 * The study's Feature studio tab (W4): the target editor and preview, feature diagnostics, feature metadata and
 * ablation, and mined features copied in as verified Pine or frozen native features. Edits go through the one study
 * text (`edit`); server-side draft changes (target-only save, mined-feature copy) ask the page to reload the draft.
 */
@Component({
  selector: 'app-rs-feature-studio',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FeatureDiagnosticsComponent,
    FeatureMetadataComponent,
    MinedFeaturesComponent,
    TargetEditorComponent,
    InspectionsPanelComponent,
  ],
  template: `
    <nav class="seg" aria-label="Feature studio sections" data-testid="rs-feature-studio">
      @for (s of sections; track s.value) {
        <button
          type="button"
          class="btn btn-sm"
          [class.on]="section() === s.value"
          [attr.aria-current]="section() === s.value ? 'true' : null"
          (click)="show(s.value)"
          [attr.data-testid]="'rs-fs-' + s.value"
        >
          {{ s.label }}
        </button>
      }
    </nav>
    <!-- Sections stay alive while hidden: a diagnosis or a preview is not lost by looking at another section. -->
    <div [hidden]="section() !== 'target'">
      <app-rs-target-editor
        [studyId]="studyId()"
        [studyJson]="studyJson()"
        [featureSource]="featureSource()"
        [draftVersion]="draftVersion()"
        [dirty]="dirty()"
        [readOnly]="readOnly()"
        [featureOutputs]="featureOutputs()"
        (edit)="edit.emit($event)"
        (draftReplaced)="draftReplaced.emit($event)"
        (openInspection)="openInspection($event)"
      />
    </div>
    <div [hidden]="section() !== 'diagnostics'">
      <app-rs-feature-diagnostics
        [studyId]="studyId()"
        [studyJson]="studyJson()"
        [featureSource]="featureSource()"
        [readOnly]="readOnly()"
        [draftVersion]="draftVersion()"
        (openInspection)="openInspection($event)"
      />
    </div>
    <div [hidden]="section() !== 'metadata'">
      <app-rs-feature-metadata
        [studyJson]="studyJson()"
        [readOnly]="readOnly()"
        [featureOutputs]="featureOutputs()"
        [runs]="runs()"
        (edit)="edit.emit($event)"
        (openRun)="openRun.emit($event)"
      />
    </div>
    <div [hidden]="section() !== 'mined'">
      <app-rs-mined-features
        [studyId]="studyId()"
        [studyJson]="studyJson()"
        [draftVersion]="draftVersion()"
        [dirty]="dirty()"
        [readOnly]="readOnly()"
        [active]="section() === 'mined'"
        (draftReplaced)="draftReplaced.emit($event)"
      />
    </div>
    <!-- Created on first visit (it reads the engine), then kept alive like the others. -->
    @if (visited().has('inspections')) {
      <div [hidden]="section() !== 'inspections'">
        <app-rs-inspections-panel [studyId]="studyId()" [focusId]="inspectionFocus()" />
      </div>
    }
  `,
  styles: [
    `
      .seg {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 10px;
      }
      .seg .on {
        border-color: var(--accent, #0071e3);
        background: color-mix(in srgb, var(--accent, #0071e3) 12%, transparent);
      }
      .btn-sm {
        padding: 2px 10px;
        font-size: 0.82rem;
      }
    `,
  ],
})
export class FeatureStudioComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly sections: readonly { value: Section; label: string }[] = [
    { value: 'target', label: 'Target' },
    { value: 'diagnostics', label: 'Diagnostics' },
    { value: 'metadata', label: 'Metadata & ablation' },
    { value: 'mined', label: 'Mined features' },
    { value: 'inspections', label: 'Past inspections' },
  ];
  readonly section = signal<Section>('target');
  readonly visited = signal<ReadonlySet<Section>>(new Set<Section>(['target']));
  /** The stored inspection to open in Past inspections ("stored as inspection #N" links here). */
  readonly inspectionFocus = signal<number | null>(null);

  /** The section is kept in the URL (`?section=`), so a reload or a shared link opens the same section. */
  ngOnInit(): void {
    const s = this.route.snapshot?.queryParamMap?.get('section') as Section | null;
    if (s && SECTIONS.includes(s)) this.show(s, false);
  }

  show(s: Section, writeUrl = true): void {
    this.section.set(s);
    if (!this.visited().has(s)) this.visited.update((v) => new Set([...v, s]));
    if (writeUrl)
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section: s },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
  }

  openInspection(id: number): void {
    this.inspectionFocus.set(id);
    this.show('inspections');
  }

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
  /** The server draft changed outside the editor (target-only save, mined-feature copy). */
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();
}
