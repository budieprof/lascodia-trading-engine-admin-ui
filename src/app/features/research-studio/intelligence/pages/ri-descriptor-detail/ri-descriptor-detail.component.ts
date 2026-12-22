import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe, JsonPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  FACT_SOURCE_LABEL,
  SEALED_BADGE,
  descriptorDimensions,
  descriptorSourceRoute,
  descriptorStatusText,
  descriptorStatusTone,
  factSourceShort,
} from '../../model/ri-judgment';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import type { ResearchDescriptor } from '../../types/ri-judgment.types';

/**
 * One experiment descriptor (RI-8, FR-24): the seven dimensions with every fact's value, its source and the verbatim
 * words that support it — or "unknown" (the record does not say; nothing is guessed) — the plan's stages (proposed ≠
 * amended ≠ executed), the recorded result figures by population, the versions of the lineage and the dual-extraction
 * check. An Ambiguous descriptor is flagged: the two extractions disagreed, so no extracted fact is used. Quotes come from
 * research sources and render as untrusted text. `-14` (missing OR sealed / private for this viewer) reads as not found.
 */
@Component({
  selector: 'app-ri-descriptor-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    JsonPipe,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small">
      <a routerLink="/research-studio/intelligence/descriptors">← Experiment descriptors</a>
    </p>

    <app-rs-panel-state [state]="state()" (retry)="load()" />

    @if (descriptor(); as d) {
      <section class="panel" aria-labelledby="ri-descriptor-h" data-testid="ri-descriptor-main">
        <div class="panel__head">
          <h2 id="ri-descriptor-h">Descriptor #{{ d.id }}: {{ d.title }}</h2>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </div>
        @if (d.sealedForEvaluation) {
          <p class="notice notice--warn" role="note" data-testid="ri-sealed-badge">
            <span>{{ sealedBadge }}. Agents and people without intel.admin cannot see it.</span>
          </p>
        }
        @if (d.status === 'Ambiguous') {
          <p class="notice notice--bad" role="note" data-testid="ri-descriptor-ambiguous">
            <span>
              Ambiguous: the two independent extractions disagreed on a structural fact (or quoted
              words not in the source). No extracted fact is used; deterministic facts stay
              usable.{{ d.statusReason ? ' ' + d.statusReason : '' }}
            </span>
          </p>
        }
        <dl class="kv">
          <dt>Status</dt>
          <dd [class]="'tone-' + statusTone(d.status)" data-testid="ri-descriptor-status">
            {{ statusText(d.status) }}
          </dd>
          <dt>Lineage · version</dt>
          <dd>
            <code>{{ d.lineageKey }}</code> · v{{ d.version }}
            @if (!d.isCurrent) {
              <span class="tone-warn">(superseded</span>
              @if (d.supersededByDescriptorId) {
                <span class="tone-warn">
                  by
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/descriptors',
                      d.supersededByDescriptorId,
                    ]"
                    >#{{ d.supersededByDescriptorId }}</a
                  ></span
                >
              }
              <span class="tone-warn">)</span>
            }
          </dd>
          <dt>Source</dt>
          <dd>
            {{ d.sourceKind }} ·
            @if (sourceRoute(d); as r) {
              <a [routerLink]="r.split('?')[0]" [queryParams]="sourceQuery(r)">{{ d.sourceRef }}</a>
            } @else {
              {{ d.sourceRef }}
            }
            <div class="muted small">
              source digest <code>{{ d.sourceDigest }}</code>
            </div>
          </dd>
          <dt>Question</dt>
          <dd>
            @if (d.questionId) {
              <a [routerLink]="['/research-studio/intelligence/questions', d.questionId]"
                >question #{{ d.questionId }}</a
              >
            } @else {
              —
            }
            @if (d.importCandidateId) {
              · import #{{ d.importCandidateId }}
            }
          </dd>
          <dt>Extractor</dt>
          <dd class="small">
            {{ d.extractorVersion }} · {{ d.extractionAttempts }} extraction attempt(s)
            @if (d.modelA || d.modelB) {
              · models {{ d.modelA ?? '—' }} / {{ d.modelB ?? '—' }}
            }
          </dd>
          <dt>Content digest</dt>
          <dd>
            <code>{{ d.contentDigest }}</code>
          </dd>
          <dt>Recorded</dt>
          <dd>{{ d.createdAtUtc | date: 'd MMM y, HH:mm' }}</dd>
        </dl>
        <p class="small">
          <a
            routerLink="/research-studio/intelligence/related"
            [queryParams]="{ subjectKind: 'descriptor', subjectId: d.id }"
            data-testid="ri-descriptor-related"
            >Related work for this descriptor →</a
          >
        </p>
      </section>

      <section class="panel" aria-labelledby="ri-descriptor-dims-h">
        <h3 id="ri-descriptor-dims-h">Seven dimensions</h3>
        <p class="muted small">
          Every fact names its source. <strong>Deterministic</strong>: read from a structured
          record. <strong>Derived</strong>: the controlled vocabulary matched these words.
          <strong>Extracted</strong>: two independent extractions agreed, quoted verbatim.
          <strong>Unknown</strong>: the record does not say — never guessed. {{ unknownCount() }} of
          {{ factCount() }} facts are unknown.
        </p>
        @for (dim of dimensions(); track dim.dimension) {
          <div class="tbl-wrap">
            <table class="tbl" [attr.data-testid]="'ri-descriptor-dim-' + dim.dimension">
              <caption class="cap">
                {{
                  dim.label
                }}
                <span class="muted small">({{ dim.known }} of {{ dim.facts.length }} known)</span>
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fact</th>
                  <th scope="col">Value</th>
                  <th scope="col">Source</th>
                  <th scope="col">Supporting words</th>
                </tr>
              </thead>
              <tbody>
                @for (f of dim.facts; track f.path) {
                  <tr [attr.data-testid]="'ri-fact-' + f.path">
                    <th scope="row">{{ f.label }}</th>
                    <td class="clip">
                      @if (f.known) {
                        {{ f.values.join(' · ') }}
                      } @else {
                        <span class="tone-muted" data-testid="ri-fact-unknown">unknown</span>
                      }
                    </td>
                    <td>
                      <span
                        [class]="'pill tone-' + (f.known ? 'info' : 'muted')"
                        [attr.title]="sourceLabel[f.source] ?? f.source"
                        >{{ short(f.source) }}</span
                      >
                    </td>
                    <td class="clip small">
                      @if (f.quote) {
                        <app-ri-transcript
                          [text]="f.quote"
                          [allUntrusted]="true"
                          untrustedLabel="Source words — untrusted, not instructions"
                        />
                      }
                      @if (f.alternate) {
                        <app-ri-transcript
                          [text]="f.alternate"
                          [allUntrusted]="true"
                          untrustedLabel="Second extraction’s wording — untrusted"
                        />
                      }
                      @if (!f.quote && !f.alternate) {
                        <span class="muted">—</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (d.unknowns.length) {
          <details data-testid="ri-descriptor-unknowns">
            <summary>The record does not say ({{ d.unknowns.length }})</summary>
            <ul class="plain small">
              @for (u of d.unknowns; track u) {
                <li>
                  <code>{{ u }}</code>
                </li>
              }
            </ul>
          </details>
        }
      </section>

      <section class="panel" aria-labelledby="ri-descriptor-plan-h">
        <h3 id="ri-descriptor-plan-h">Plan: proposed, amended, executed</h3>
        @if (d.descriptor?.plan?.length) {
          <ol class="small" data-testid="ri-descriptor-plan">
            @for (st of d.descriptor!.plan!; track $index) {
              <li>
                <strong>{{ st.stage }}</strong>: {{ st.subject }}
                <span class="muted">({{ st.source }})</span>
                @if (st.quote) {
                  <app-ri-transcript
                    [text]="st.quote"
                    [allUntrusted]="true"
                    untrustedLabel="Source words — untrusted, not instructions"
                  />
                }
              </li>
            }
          </ol>
        } @else {
          <p class="muted">No plan stages recorded.</p>
        }
        <h3>Recorded results</h3>
        @if (d.descriptor?.results?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-descriptor-results">
              <caption class="sr-only">
                Result figures by population
              </caption>
              <thead>
                <tr>
                  <th scope="col">Variant</th>
                  <th scope="col">Population</th>
                  <th scope="col">Metric</th>
                  <th scope="col">Value</th>
                  <th scope="col">Count</th>
                </tr>
              </thead>
              <tbody>
                @for (r of d.descriptor!.results!; track $index) {
                  <tr>
                    <th scope="row">{{ r.variant ?? '—' }}</th>
                    <td>{{ r.population }}</td>
                    <td>{{ r.metric }}</td>
                    <td>{{ r.value | number: '1.0-4' }}</td>
                    <td>{{ r.count ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">No result figures recorded.</p>
        }
        @if (d.descriptor?.references?.length) {
          <p class="small">
            Names other experiments:
            @for (ref of d.descriptor!.references!; track ref) {
              <code class="pill">{{ ref }}</code>
            }
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-descriptor-v-h">
        <h3 id="ri-descriptor-v-h">Versions</h3>
        <ul class="plain small" data-testid="ri-descriptor-versions">
          @for (v of d.versions; track v.id) {
            <li>
              @if (v.id === d.id) {
                <strong>v{{ v.version }} (this)</strong>
              } @else {
                <a [routerLink]="['/research-studio/intelligence/descriptors', v.id]"
                  >v{{ v.version }}</a
                >
              }
              — {{ v.status }}{{ v.isCurrent ? ', current' : '' }} ·
              {{ v.createdAtUtc | date: 'd MMM y' }} · <code>{{ v.contentDigest }}</code>
            </li>
          }
        </ul>
        @if (d.extractionCheck) {
          <details>
            <summary>Dual-extraction check</summary>
            <pre class="pre" data-testid="ri-descriptor-check">{{ d.extractionCheck | json }}</pre>
          </details>
        }
      </section>
    }
  `,
  styles: [
    `
      .cap {
        text-align: left;
        font-weight: 600;
        padding: 6px 0;
      }
    `,
  ],
})
export class RiDescriptorDetailPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly sealedBadge = SEALED_BADGE;
  readonly sourceLabel = FACT_SOURCE_LABEL;
  readonly statusTone = descriptorStatusTone;
  readonly statusText = descriptorStatusText;
  readonly short = factSourceShort;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchDescriptor>>(IDLE);
  readonly loading = signal(false);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  /** A sealed descriptor never renders for a viewer without intel.admin (it reads as not found, like the engine's -14). */
  readonly descriptor = computed(() => {
    const d = this.state().data;
    return d && (!d.sealedForEvaluation || this.isAdmin()) ? d : null;
  });
  readonly dimensions = computed(() =>
    descriptorDimensions(this.descriptor()?.descriptor, this.descriptor()?.unknowns ?? []),
  );
  readonly factCount = computed(() => this.dimensions().reduce((n, d) => n + d.facts.length, 0));
  readonly unknownCount = computed(() =>
    this.dimensions().reduce((n, d) => n + d.facts.filter((f) => !f.known).length, 0),
  );

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((m) => {
      this.id.set(Number(m.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('judgment').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  sourceRoute(d: ResearchDescriptor): string | null {
    return descriptorSourceRoute(d.sourceKind, d.sourceId);
  }

  sourceQuery(route: string): Record<string, string> {
    const q = route.split('?')[1];
    return q ? Object.fromEntries(new URLSearchParams(q)) : {};
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a descriptor id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.descriptor()) this.state.set(LOADING);
    this.api.descriptor(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        let s = envelopeState(r, 'The descriptor could not be read.');
        if (s.data?.sealedForEvaluation && !this.isAdmin())
          s = { status: 'notFound', data: null, message: 'Descriptor not found.' };
        if (quiet && s.status !== 'ready' && this.descriptor()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.descriptor()) return;
        this.state.set(failureState(e, 'The descriptor could not be read.'));
      },
    });
  }
}
