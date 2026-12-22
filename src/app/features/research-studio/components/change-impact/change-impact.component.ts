import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import {
  EFFECT_TONE,
  affectedTrials,
  effectCounts,
  effectText,
  impactProblem,
  impactQuery,
  sideText,
  type ImpactTarget,
} from '../../model/change-impact';
import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchStudyRevisionSummary } from '../../research-studio.types';
import type { StudyChangeImpact } from '../../types/impact.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * "What this change affects" (roadmap S1, `GET studies/{id}/impact`, studio.read): a frozen revision against another
 * revision or the CURRENT DRAFT — the changed document paths and program lines, the §5 invalidation, every stored trial's
 * effect (unchanged / rescore / may refit / refit / removed, with its reason), the releases built from those trials and
 * every binding serving a release of the study, ALWAYS untouched (a save never reaches a binding). Read-only: computed by the
 * engine from stored rows; nothing is fitted or written.
 */
@Component({
  selector: 'app-rs-change-impact',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PanelStateComponent, StudioUtcPipe],
  template: `
    <form
      class="pick"
      (ngSubmit)="load()"
      aria-label="Choose what to compare"
      data-testid="rs-impact-form"
    >
      <label>
        Baseline revision
        <select class="input" name="from" [(ngModel)]="from" data-testid="rs-impact-from">
          <option [ngValue]="null">The latest revision</option>
          @for (r of revisions(); track r.id) {
            <option [ngValue]="r.id">
              Revision {{ r.revisionNumber }}{{ r.note ? ' — ' + r.note : '' }}
            </option>
          }
        </select>
      </label>
      <label>
        Against
        <select class="input" name="to" [(ngModel)]="to" data-testid="rs-impact-to">
          <option [ngValue]="'draft'">The current draft</option>
          @for (r of revisions(); track r.id) {
            <option [ngValue]="r.id">Revision {{ r.revisionNumber }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm" data-testid="rs-impact-run">Show the impact</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>

    <app-rs-panel-state [state]="state()" (retry)="load()" />
    @if (state().data; as d) {
      <p class="summary" role="status" data-testid="rs-impact-summary">
        {{ sideText(d.from) }} → {{ sideText(d.to) }}: {{ d.summary }}
      </p>
      @if (!d.comparable) {
        <p class="bad" role="alert" data-testid="rs-impact-not-comparable">
          Not comparable: {{ d.notComparableReason }}
        </p>
        @for (p of problemsOf(d); track p) {
          <p class="small bad">{{ p }}</p>
        }
      } @else {
        @if (d.invalidation; as inv) {
          <section aria-labelledby="rs-imp-inv" data-testid="rs-impact-invalidation">
            <h4 id="rs-imp-inv">Invalidation</h4>
            <p>
              Changed stages: <strong>{{ inv.changedStages.join(', ') || 'none' }}</strong> ·
              recompute: {{ inv.recompute.join(', ') || 'nothing' }} ·
              <span [class.bad]="inv.requiresFits">{{
                inv.requiresFits ? 'fits needed' : 'no fit needed'
              }}</span>
            </p>
          </section>
        }

        <section aria-labelledby="rs-imp-doc">
          <h4 id="rs-imp-doc">What changed</h4>
          @if (d.source; as src) {
            <p class="small" data-testid="rs-impact-source">
              @if (src.changed) {
                Feature program: +{{ src.linesAdded }} / −{{ src.linesRemoved }} lines ({{
                  src.linesBefore
                }}
                → {{ src.linesAfter }}), first change at line {{ src.firstChangedLine }}.
              } @else {
                Feature program unchanged.
              }
            </p>
          }
          @if (d.documentChanges.length) {
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Changed document paths">
              <table class="tbl" data-testid="rs-impact-paths">
                <caption class="sr-only">
                  Changed paths of the study document
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Path</th>
                    <th scope="col">Change</th>
                    <th scope="col">Before</th>
                    <th scope="col">After</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of d.documentChanges; track c.path) {
                    <tr>
                      <th scope="row">
                        <code>{{ c.path }}</code>
                      </th>
                      <td>{{ c.kind }}</td>
                      <td class="clip">
                        <code>{{ c.before ?? '—' }}</code>
                      </td>
                      <td class="clip">
                        <code>{{ c.after ?? '—' }}</code>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (d.documentChangesTruncated) {
              <p class="small muted">Only the first 200 changed paths are listed.</p>
            }
          } @else {
            <p class="small">No document path changed.</p>
          }
        </section>

        <section aria-labelledby="rs-imp-trials" data-testid="rs-impact-trials">
          <h4 id="rs-imp-trials">Stored trials</h4>
          @if (counts().length) {
            <p class="chips">
              @for (c of counts(); track c.effect) {
                <span
                  class="chip"
                  [class]="'chip tone-' + (tone[c.effect] ?? 'muted')"
                  [attr.data-testid]="'rs-impact-count-' + c.effect"
                >
                  {{ c.count }} {{ effectText(c.effect) }}
                </span>
              }
            </p>
          }
          @if (affected().length) {
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Affected trials">
              <table class="tbl">
                <caption class="sr-only">
                  Every trial the change affects, with its reason
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">Trial</th>
                    <th scope="col">Effect</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of affected(); track t.trialId) {
                    <tr [attr.data-testid]="'rs-impact-trial-' + t.trialId">
                      <td>#{{ t.runId }}</td>
                      <th scope="row">
                        {{ t.key }}
                        <span class="small muted">{{ t.featureSet }} / {{ t.learnerId }}</span>
                      </th>
                      <td>
                        <span class="chip" [class]="'chip tone-' + (tone[t.effect] ?? 'muted')">{{
                          effectText(t.effect)
                        }}</span>
                      </td>
                      <td class="small">{{ t.reason }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else if (d.runs.length) {
            <p class="small">Every stored trial is unchanged.</p>
          } @else {
            <p class="small">No completed run of the baseline revision.</p>
          }
        </section>

        <section aria-labelledby="rs-imp-rel" data-testid="rs-impact-releases">
          <h4 id="rs-imp-rel">Releases built from these trials</h4>
          @if (d.releases.length) {
            <ul class="plain">
              @for (r of d.releases; track r.releaseId) {
                <li [attr.data-testid]="'rs-impact-release-' + r.releaseId">
                  Release #{{ r.releaseId }} ({{ r.candidateKey }}, revision {{ r.revisionNumber }},
                  {{ r.status }}):
                  <span class="chip" [class]="'chip tone-' + (tone[r.effect] ?? 'muted')">{{
                    effectText(r.effect)
                  }}</span>
                  <span class="small">{{ r.reason }} A release never changes in place.</span>
                </li>
              }
            </ul>
          } @else {
            <p class="small">No release was built from these trials.</p>
          }
        </section>

        <section aria-labelledby="rs-imp-bind" data-testid="rs-impact-bindings">
          <h4 id="rs-imp-bind">Model bindings</h4>
          @for (b of d.bindings; track b.bindingId) {
            <p [attr.data-testid]="'rs-impact-binding-' + b.bindingId">
              <span class="chip tone-ok">untouched</span>
              <strong>{{ b.alias }}</strong> v{{ b.version }} keeps serving
              @for (e of b.effectiveRevisions; track e.revisionId) {
                release #{{ e.releaseId }} ({{ e.phase }}, {{ e.status
                }}{{
                  e.effectiveFromUtc ? ', since ' + (e.effectiveFromUtc | rsUtc: 'd MMM y') : ''
                }}){{ $last ? '' : ', ' }}
              } @empty {
                no revision
              }
              <span class="small muted">— {{ b.reason }}</span>
            </p>
          } @empty {
            <p class="small">
              No binding serves a release of this study. A saved change never reaches a binding.
            </p>
          }
        </section>
      }
    }
  `,
  styleUrls: ['../../styles/rs-ops.scss'],
  styles: [
    `
      :host {
        display: block;
        max-width: 100%;
        min-width: 0;
      }
      .pick {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        align-items: flex-end;
        max-width: 100%;
      }
      /* A long revision note must never widen the page: the select shrinks to the panel (the note stays in the option). */
      .pick label {
        display: flex;
        flex-direction: column;
        min-width: 0;
        max-width: 100%;
      }
      .pick select {
        max-width: 100%;
        min-width: 0;
        text-overflow: ellipsis;
      }
      .summary {
        font-weight: 600;
      }
      .clip {
        max-width: 28ch;
        overflow-wrap: anywhere;
      }
      .tone-ok {
        color: var(--ok, #1b7f3b);
      }
      .tone-info {
        color: var(--info, #1f5fa8);
      }
      .tone-warn {
        color: var(--warn, #8a5a00);
      }
      .tone-bad {
        color: var(--bad, #b3261e);
      }
    `,
  ],
})
export class ChangeImpactComponent implements OnChanges {
  private readonly api = inject(ResearchStudioApiService);

  readonly studyId = input.required<number>();
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);
  /** The saved draft version: a newer save re-reads a draft comparison. */
  readonly draftVersion = input(0);

  from: number | null = null;
  to: ImpactTarget = 'draft';
  readonly tone = EFFECT_TONE;
  readonly effectText = effectText;
  readonly sideText = sideText;
  readonly problem = signal<string | null>(null);
  readonly state = signal<PanelState<StudyChangeImpact>>(LOADING);
  readonly counts = computed(() => effectCounts(this.state().data?.runs ?? []));
  readonly affected = computed(() => affectedTrials(this.state().data?.runs ?? []));

  ngOnChanges(): void {
    if (this.to === 'draft' || this.state().status === 'loading') this.load();
  }

  problemsOf(d: StudyChangeImpact): string[] {
    return [...(d.from?.problems ?? []), ...(d.to?.problems ?? [])];
  }

  load(): void {
    const p = impactProblem(this.from, this.to);
    this.problem.set(p);
    if (p) return;
    const q = impactQuery(this.from, this.to);
    this.state.set(LOADING);
    this.api.impact(this.studyId(), q.fromRevisionId, q.toRevisionId).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the impact.', () => false)),
      error: (e) => this.state.set(failureState(e, 'Could not compute the impact.')),
    });
  }
}
