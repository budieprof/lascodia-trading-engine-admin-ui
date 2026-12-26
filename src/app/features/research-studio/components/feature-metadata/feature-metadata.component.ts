import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { docParses, parseOptionalNumber } from '../../model/data-edits';
import {
  FEATURE_TYPES,
  ON_VIOLATION,
  ablationProblems,
  ablationVariants,
  invalidatesReuse,
  metaProblems,
  readAblation,
  readMetadata,
  setAblation,
  setMetaField,
  setsAndLearners,
  type FeatureMeta,
  type MetaKey,
} from '../../model/feature-edits';
import { fmt, signed } from '../../research-studio.logic';
import { StudioUtcPipe } from '../studio-pipes';
import type { ResearchStudyRun } from '../../research-studio.types';

/**
 * W4 feature metadata (`features.metadata.<output>`: stable id, description, type, unit, range, on-violation,
 * dependencies — type/unit/range/on-violation join the features stage hash, so changing them means no fit is reused)
 * and feature ablation (`features.ablation`: `<base>-minus-<col>` variants on identical rows, learner stage only), with
 * the selected run's ablation results (paired deltas variant − base).
 */
@Component({
  selector: 'app-rs-feature-metadata',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective, FormsModule, StudioUtcPipe],
  template: `
    <section class="panel" aria-labelledby="rs-fm-title" data-testid="rs-feature-metadata">
      <h3 id="rs-fm-title">Feature metadata</h3>
      <p class="note">
        Type, unit, range and on-violation join the features stage hash: changing them recomputes
        every fit that reads the feature. The description does not.
      </p>
      @if (!parses()) {
        <p class="banner banner--error" role="alert">
          The study document has a syntax error: fix it in the Study tab first.
        </p>
      }
      @if (error()) {
        <p class="banner banner--error" role="alert">{{ error() }}</p>
      }
      @if (!names().length) {
        <p class="small muted" role="status">
          No feature outputs yet: the feature program's titled plots appear here.
        </p>
      }
      @for (name of names(); track name) {
        @let m = metaFor(name);
        <details
          class="item"
          [open]="open() === name"
          (toggle)="onToggle(name, $any($event.target).open)"
        >
          <summary>
            <code>{{ name }}</code>
            @if (m) {
              <span class="tag">{{ m.type ?? 'float' }}{{ m.unit ? ' · ' + m.unit : '' }}</span>
            } @else {
              <span class="tag">no metadata</span>
            }
            @if (m?.provenance) {
              <span class="tag">copied ({{ $any(m!.provenance)['translation'] ?? 'mined' }})</span>
            }
            @if (problems()[name]) {
              <span class="tag tag--warn">{{ problems()[name].length }} problem(s)</span>
            }
          </summary>
          <div class="row">
            <label class="field"
              ><span>Stable id</span>
              <input
                class="input"
                [value]="m?.id ?? ''"
                [readOnly]="locked()"
                (change)="set(name, 'id', $any($event.target).value.trim())"
              />
            </label>
            <label class="field"
              ><span>Type <span class="muted">(blocks reuse)</span></span>
              <select
                class="input"
                [appSelectValue]="m?.type ?? ''"
                [disabled]="locked()"
                (change)="set(name, 'type', $any($event.target).value)"
                [attr.data-testid]="'rs-fm-type-' + name"
              >
                <option value="">float (default)</option>
                @for (t of types; track t) {
                  <option [value]="t">{{ t }}</option>
                }
              </select>
            </label>
            <label class="field"
              ><span>Unit <span class="muted">(blocks reuse)</span></span>
              <input
                class="input num"
                [value]="m?.unit ?? ''"
                [readOnly]="locked()"
                placeholder="pips, atr, %"
                (change)="set(name, 'unit', $any($event.target).value.trim())"
              />
            </label>
            <label class="field"
              ><span>Min</span>
              <input
                class="input num"
                type="number"
                [value]="m?.min ?? ''"
                [readOnly]="locked()"
                (change)="set(name, 'min', num($any($event.target).value))"
              />
            </label>
            <label class="field"
              ><span>Max</span>
              <input
                class="input num"
                type="number"
                [value]="m?.max ?? ''"
                [readOnly]="locked()"
                (change)="set(name, 'max', num($any($event.target).value))"
              />
            </label>
            <label class="field"
              ><span>Out of range / wrong type</span>
              <select
                class="input"
                [appSelectValue]="m?.onViolation ?? ''"
                [disabled]="locked()"
                (change)="set(name, 'onViolation', $any($event.target).value)"
              >
                <option value="">engine default</option>
                @for (o of onViolation; track o) {
                  <option [value]="o">{{ o }}</option>
                }
              </select>
            </label>
          </div>
          <div class="row">
            <label class="field field--wide"
              ><span>Description</span>
              <input
                class="input"
                maxlength="2000"
                [value]="m?.description ?? ''"
                [readOnly]="locked()"
                (change)="set(name, 'description', $any($event.target).value)"
              />
            </label>
            <label class="field field--wide"
              ><span>Depends on (comma separated)</span>
              <input
                class="input"
                [value]="(m?.dependsOn ?? []).join(', ')"
                [readOnly]="locked()"
                (change)="set(name, 'dependsOn', list($any($event.target).value))"
              />
            </label>
          </div>
          @if (problems()[name]; as ps) {
            <ul class="problems">
              @for (p of ps; track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
        </details>
      }

      <h3 class="mt">Ablation</h3>
      <p class="note">
        Each variant drops one feature of the base set and is fitted on the same rows (learner stage
        only: existing fits are kept).
      </p>
      <label class="field"
        ><span
          ><input
            type="checkbox"
            [checked]="!!ablation()"
            [disabled]="locked() || !setNames().length"
            (change)="toggleAblation($any($event.target).checked)"
            data-testid="rs-fm-ablation-on"
          />
          Ablate a feature set</span
        ></label
      >
      @if (ablation(); as a) {
        <div class="row">
          <label class="field"
            ><span>Base set</span>
            <select
              class="input"
              [appSelectValue]="a.base"
              [disabled]="locked()"
              (change)="setAblationBase($any($event.target).value)"
            >
              @for (s of setNames(); track s) {
                <option [value]="s">{{ s }} ({{ sl().sets[s].length }})</option>
              }
            </select>
          </label>
          <fieldset class="field">
            <legend>Learners (none = all)</legend>
            @for (l of sl().learners; track l) {
              <label class="small"
                ><input
                  type="checkbox"
                  [checked]="(a.learners ?? []).includes(l)"
                  [disabled]="locked()"
                  (change)="toggleAblationLearner(l, $any($event.target).checked)"
                />
                {{ l }}</label
              >
            }
          </fieldset>
        </div>
        <p class="small">Adds {{ variants().length }} set(s): {{ variants().join(', ') || '—' }}</p>
        @if (ablationIssues().length) {
          <ul class="problems">
            @for (p of ablationIssues(); track p) {
              <li>{{ p }}</li>
            }
          </ul>
        }
      }
      @if (completed().length) {
        <label class="field"
          ><span>Results of run</span>
          <select
            class="input"
            [ngModel]="resultRunId()"
            (ngModelChange)="pickRun($event)"
            data-testid="rs-fm-ablation-run"
          >
            @for (r of completed(); track r.id) {
              <option [ngValue]="r.id">
                #{{ r.id }} · rev {{ r.revisionNumber }} ·
                {{ r.completedAtUtc ?? r.queuedAtUtc | rsUtc: 'd MMM y, HH:mm' : true }}
              </option>
            }
          </select>
        </label>
      }
      @if (ablationRun(); as run) {
        <p class="small">
          Ablation results of run #{{ run.id }} (Brier skill of the base set and of each variant).
          The paired delta with its interval is in
          <button
            type="button"
            class="link"
            data-testid="rs-fm-open-run"
            (click)="openRun.emit({ runId: run.id })"
          >
            Runs &amp; results, run #{{ run.id }}</button
          >.
        </p>
        <div
          class="tbl-wrap"
          tabindex="0"
          role="region"
          [attr.aria-label]="'Ablation results of run ' + run.id + ' table'"
        >
          <table class="tbl" data-testid="rs-fm-ablation-results">
            <caption class="sr-only"> Ablation results of run #{{ run.id }} </caption>
            <thead>
              <tr>
                <th scope="col">Dropped</th>
                <th scope="col">Variant set</th>
                <th scope="col">Learner</th>
                <th scope="col" class="num">Rows</th>
                <th scope="col" class="num">Base skill (fraction)</th>
                <th scope="col" class="num">Variant skill (fraction)</th>
                <th scope="col" class="num">Variant − base</th>
              </tr>
            </thead>
            <tbody>
              @for (r of run.listSummary!.ablations; track r.variantSet + r.learnerId) {
                <tr>
                  <th scope="row">
                    <code>{{ r.dropped }}</code>
                  </th>
                  <td>
                    <code>{{ r.variantSet }}</code>
                  </td>
                  <td>{{ r.learnerId }}</td>
                  <td class="num">{{ r.rows }}</td>
                  <td class="num">{{ fmt(r.baseSkill, 4) }}</td>
                  <td class="num">{{ fmt(r.variantSkill, 4) }}</td>
                  <td class="num">
                    {{
                      r.baseSkill === null || r.variantSkill === null
                        ? '—'
                        : signed(r.variantSkill - r.baseSkill, 4)
                    }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="small muted" role="status" data-testid="rs-fm-ablation-none">
          {{
            completed().length
              ? resultRun()?.listSummary
                ? 'This run has no ablation results.'
                : 'This run’s list entry carries no summary yet.'
              : 'No completed run yet.'
          }}
        </p>
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class FeatureMetadataComponent {
  readonly studyJson = input('');
  readonly readOnly = input(true);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly edit = output<VisualEdit>();
  /** A run named here opens in Runs & results (the page owns the tab switch). */
  readonly openRun = output<{ runId: number; trialId?: number | null }>();

  readonly types = FEATURE_TYPES;
  readonly onViolation = ON_VIOLATION;
  readonly num = parseOptionalNumber;
  readonly fmt = fmt;
  readonly signed = signed;
  readonly error = signal<string | null>(null);
  readonly open = signal<string | null>(null);
  readonly parses = computed(() => docParses(this.studyJson()));
  readonly locked = computed(() => this.readOnly() || !this.parses());
  readonly meta = computed(() => readMetadata(this.studyJson()));

  /** The output's metadata, or null when the document declares none for it. */
  metaFor(name: string): FeatureMeta | null {
    return Object.prototype.hasOwnProperty.call(this.meta(), name) ? this.meta()[name] : null;
  }
  readonly names = computed(() => [
    ...new Set([...this.featureOutputs(), ...Object.keys(this.meta())]),
  ]);
  readonly problems = computed(() => metaProblems(this.meta(), this.featureOutputs()));
  readonly sl = computed(() => setsAndLearners(this.studyJson()));
  readonly setNames = computed(() => Object.keys(this.sl().sets));
  readonly ablation = computed(() => readAblation(this.studyJson()));
  readonly variants = computed(() =>
    this.ablation() ? ablationVariants(this.ablation()!.base, this.sl().sets) : [],
  );
  readonly ablationIssues = computed(() =>
    this.ablation() ? ablationProblems(this.ablation()!, this.sl().sets, this.sl().learners) : [],
  );
  readonly completed = computed(() => this.runs().filter((r) => r.status === 'Completed'));
  readonly resultRunId = signal<number | null>(null);
  /** The chosen run from the runs list (W11c: its `listSummary` carries the ablations — no per-run read). */
  readonly resultRun = computed(
    () => this.completed().find((r) => r.id === this.resultRunId()) ?? null,
  );
  readonly ablationRun = computed(() => {
    const r = this.resultRun();
    return r && (r.listSummary?.ablations.length ?? 0) > 0 ? r : null;
  });

  constructor() {
    effect(() => {
      const first = this.completed()[0]?.id ?? null;
      untracked(() => {
        if (this.resultRunId() === null && first !== null) this.pickRun(first);
      });
    });
  }

  pickRun(id: number | null): void {
    this.resultRunId.set(id);
  }

  list(v: string): string[] {
    return v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }

  onToggle(name: string, isOpen: boolean): void {
    if (isOpen) this.open.set(name);
    else if (this.open() === name) this.open.set(null);
  }

  private apply(fn: (t: string) => string, label: string): void {
    if (this.locked()) return;
    try {
      const next = fn(this.studyJson());
      this.error.set(null);
      if (next !== this.studyJson()) this.edit.emit({ text: next, label });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'The edit could not be applied.');
    }
  }

  set(name: string, key: MetaKey, value: unknown): void {
    this.apply(
      (t) => setMetaField(t, name, key, value),
      `${invalidatesReuse(key) ? 'Change' : 'Describe'} the ${key} of ${name}`,
    );
  }

  toggleAblation(on: boolean): void {
    const base = this.setNames().find((s) => this.sl().sets[s].length >= 2) ?? this.setNames()[0];
    this.apply(
      (t) => setAblation(t, on && base ? { base, learners: null } : null),
      on ? 'Ablate a feature set' : 'Remove the ablation',
    );
  }

  setAblationBase(base: string): void {
    this.apply(
      (t) => setAblation(t, { base, learners: this.ablation()?.learners ?? null }),
      'Change the ablation base',
    );
  }

  toggleAblationLearner(id: string, on: boolean): void {
    const a = this.ablation();
    if (!a) return;
    const cur = a.learners ?? [];
    const next = on ? [...cur.filter((x) => x !== id), id] : cur.filter((x) => x !== id);
    this.apply(
      (t) => setAblation(t, { base: a.base, learners: next.length ? next : null }),
      'Choose ablation learners',
    );
  }
}
