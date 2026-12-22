import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import {
  CHANNEL_LABEL,
  CLASSIFICATION_LABEL,
  SEALED_BADGE,
  channelRanks,
  classificationTone,
  noRelevantPrecedent,
  relatedItemRoute,
  relatedQueryProblems,
  visibleToViewer,
} from '../../model/ri-judgment';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  RELATED_SUBJECT_KINDS,
  type RelatedQuery,
  type RelatedSubjectKind,
  type RelatedWorkItem,
  type RelatedWorkResult,
} from '../../types/ri-judgment.types';

/**
 * Related work (RI-8, FR-25): for a question in words, or a record (descriptor / question / finding), the engine ranks
 * earlier work in separate channels — identity, structured descriptor overlap, lexical, explicit links (and, for agents
 * only, a model channel) — and explains each result: what matches, what differs (unknowns stated), what can be reused
 * (the EXECUTED implementation, never the amended-away proposal) and its classification. READ-ONLY: nothing is merged,
 * linked, superseded or suppressed; a duplicate classification is advice. When no record reaches a relevance floor the
 * answer is "No relevant precedent" — its own state, never an empty list. `?q=` / `?subjectKind=&subjectId=` deep-link.
 */
@Component({
  selector: 'app-ri-related',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, FormsModule, RouterLink, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <section class="panel" aria-labelledby="ri-related-h">
      <h2 id="ri-related-h">Related work</h2>
      <p class="muted small">
        Which earlier experiments bear on a question, and how: identity, structured overlap, lexical
        and link channels ranked separately, each result with what matches, what differs and what
        can be reused. Read-only — nothing is merged, no confirmation status transfers.
      </p>
      <form class="filters" (submit)="$event.preventDefault(); submit()" aria-label="Related work">
        <label class="grow">
          Question ({{ q().trim().length }}/1000)
          <input
            class="input"
            type="search"
            name="q"
            maxlength="1000"
            [ngModel]="q()"
            (ngModelChange)="q.set($event)"
            data-testid="ri-related-q"
          />
        </label>
        <label>
          or a record
          <select
            name="subjectKind"
            [ngModel]="subjectKind()"
            (ngModelChange)="subjectKind.set($event)"
            data-testid="ri-related-kind"
          >
            <option value="">—</option>
            @for (k of subjectKinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label>
          Record id
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            name="subjectId"
            [ngModel]="subjectId()"
            (ngModelChange)="subjectId.set($event)"
            data-testid="ri-related-id"
          />
        </label>
        <label>
          Results
          <input
            class="input"
            type="number"
            min="1"
            max="50"
            step="1"
            name="take"
            [ngModel]="take()"
            (ngModelChange)="take.set($event)"
            data-testid="ri-related-take"
          />
        </label>
        <button
          type="submit"
          class="btn"
          [disabled]="problems().length > 0"
          data-testid="ri-related-submit"
        >
          Explain
        </button>
      </form>
      @if (touched()) {
        @for (p of problems(); track p) {
          <p class="small tone-warn" role="status">{{ p }}</p>
        }
      }

      <app-rs-panel-state [state]="state()" (retry)="run()" />

      @if (state().data; as r) {
        <div data-testid="ri-related-answer">
          <p class="small muted" data-testid="ri-related-meta">
            Retrieval <code>{{ r.retrievalVersion }}</code> · embeddings
            {{ r.embeddingsUsed ? 'used' : 'not used (no provider)' }}
            @if (r.modelUsed) {
              · model {{ r.modelId }}
            }
            @if (r.belowRelevanceFloor) {
              · {{ r.belowRelevanceFloor }} below the relevance floor
            }
          </p>

          <details class="small">
            <summary>What the question asks (the probe)</summary>
            <dl class="kv" data-testid="ri-related-probe">
              <dt>Decision</dt>
              <dd>{{ r.probe.decisionKind ?? 'not stated' }}</dd>
              <dt>Identity keys</dt>
              <dd>
                @for (k of r.probe.identityKeys; track k) {
                  <code class="pill">{{ k }}</code>
                } @empty {
                  none
                }
              </dd>
              @for (c of probeConcepts(r); track c.dimension) {
                <dt>{{ c.dimension }}</dt>
                <dd>{{ c.values.join(', ') }}</dd>
              }
            </dl>
          </details>

          @if (none()) {
            <p class="notice notice--warn" role="status" data-testid="ri-related-none">
              <span><strong>No relevant precedent.</strong> {{ r.note }}</span>
            </p>
          } @else {
            <p class="muted small" data-testid="ri-related-note">{{ r.note }}</p>
            <ol class="plain">
              @for (it of items(); track it.key) {
                <li
                  class="panel"
                  [class.untrusted]="it.classification === 'genuine-contradiction'"
                  [attr.data-testid]="'ri-related-item-' + it.key"
                >
                  <div class="row">
                    <strong>#{{ it.rank }}</strong>
                    <span
                      [class]="'pill tone-' + tone(it.classification)"
                      data-testid="ri-related-class"
                      >{{ classLabel[it.classification] ?? it.classification }}</span
                    >
                    @if (itemRoute(it); as link) {
                      <a [routerLink]="link">{{ it.kind }} #{{ it.id }}</a>
                    } @else {
                      <span>{{ it.kind }} #{{ it.id }}</span>
                    }
                    <span class="clip">{{ it.title }}</span>
                    @if (it.sealed) {
                      <span
                        class="pill tone-warn"
                        [attr.title]="sealedBadge"
                        data-testid="ri-sealed-badge"
                        >Sealed</span
                      >
                    }
                    @if (it.descriptorStatus === 'Ambiguous') {
                      <span class="pill tone-bad">Ambiguous descriptor</span>
                    }
                  </div>
                  <p class="small muted">{{ it.classificationReason }}</p>
                  <p class="small">
                    Channels:
                    @for (c of ranks(it); track c.channel) {
                      <span
                        class="pill tone-info"
                        [attr.title]="channelLabel[c.channel] ?? c.channel"
                        >{{ c.channel }} #{{ c.rank }}</span
                      >
                    }
                    · score {{ it.score | number: '1.0-4' }}
                    @if (it.relevantBy?.length) {
                      · relevant by {{ it.relevantBy!.join(', ') }}
                    }
                  </p>
                  <div class="cols">
                    <div>
                      <h4>Matches</h4>
                      <ul class="small" data-testid="ri-related-matches">
                        @for (m of it.matches; track m) {
                          <li>{{ m }}</li>
                        } @empty {
                          <li class="muted">nothing stated</li>
                        }
                      </ul>
                    </div>
                    <div>
                      <h4>Differs</h4>
                      <ul class="small" data-testid="ri-related-differs">
                        @for (m of it.differs; track m) {
                          <li>{{ m }}</li>
                        } @empty {
                          <li class="muted">nothing stated</li>
                        }
                      </ul>
                    </div>
                    <div>
                      <h4>Reusable</h4>
                      <ul class="small" data-testid="ri-related-reusable">
                        @for (m of it.reusable; track m) {
                          <li>{{ m }}</li>
                        } @empty {
                          <li class="muted">nothing</li>
                        }
                      </ul>
                    </div>
                  </div>
                  <p class="small" data-testid="ri-related-impl">
                    Executed: <strong>{{ it.executedImplementation ?? 'unknown' }}</strong>
                    @if (
                      it.proposedImplementation &&
                      it.proposedImplementation !== it.executedImplementation
                    ) {
                      · proposed {{ it.proposedImplementation }} (not what ran — not reused)
                    }
                    · result {{ it.resultKind }}
                  </p>
                  @if (it.unknowns.length) {
                    <p class="small tone-muted">Unknown: {{ it.unknowns.join(', ') }}</p>
                  }
                </li>
              }
            </ol>
          }

          @if (contradictions().length) {
            <section aria-labelledby="ri-related-contra-h" data-testid="ri-related-contradictions">
              <h3 id="ri-related-contra-h" class="tone-bad">Contradictions (both kept)</h3>
              <ul class="plain small">
                @for (c of contradictions(); track c.keyA + c.keyB) {
                  <li class="untrusted">
                    <code>{{ c.keyA }}</code> vs <code>{{ c.keyB }}</code>: {{ c.why }}
                    <span class="muted">(overlap: {{ c.scopeOverlap }})</span>
                  </li>
                }
              </ul>
            </section>
          }

          <details class="small">
            <summary>Channels ({{ channels().length }})</summary>
            <div class="tbl-wrap">
              <table class="tbl" data-testid="ri-related-channels">
                <caption class="sr-only">
                  Channel hits
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col">Candidates</th>
                    <th scope="col">Hits (rank · key · evidence)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (ch of channels(); track ch.channel) {
                    <tr>
                      <th scope="row">{{ channelLabel[ch.channel] ?? ch.channel }}</th>
                      <td>{{ ch.candidates }}</td>
                      <td>
                        @for (h of ch.hits; track h.key) {
                          <div>
                            #{{ h.rank }} <code>{{ h.key }}</code>
                            <span class="muted">{{ h.evidence.join('; ') }}</span>
                          </div>
                        } @empty {
                          <span class="muted">no hit</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </details>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .grow {
        flex: 1 1 18rem;
        min-width: 0;
      }
      .cols {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
        gap: 8px;
      }
      h4 {
        margin: 4px 0;
        font-size: 0.8rem;
      }
    `,
  ],
})
export class RiRelatedPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly subjectKinds = RELATED_SUBJECT_KINDS;
  readonly classLabel = CLASSIFICATION_LABEL;
  readonly channelLabel = CHANNEL_LABEL;
  readonly sealedBadge = SEALED_BADGE;
  readonly tone = classificationTone;
  readonly ranks = channelRanks;

  readonly q = signal('');
  readonly subjectKind = signal<RelatedSubjectKind | ''>('');
  readonly subjectId = signal<number | null>(null);
  readonly take = signal(10);
  readonly touched = signal(false);
  readonly state = signal<PanelState<RelatedWorkResult>>(IDLE);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));

  readonly request = computed<RelatedQuery>(() => {
    const text = this.q().trim();
    const kind = this.subjectKind() || null;
    const id = Number(this.subjectId());
    return {
      q: text || null,
      subjectKind: kind,
      subjectId: kind && Number.isInteger(id) && id > 0 ? id : null,
      take: Number(this.take()),
    };
  });
  readonly problems = computed(() => relatedQueryProblems(this.request()));
  readonly items = computed(() =>
    visibleToViewer(this.state().data?.results ?? [], this.isAdmin(), (i) => i.sealed),
  );
  /** Keys of sealed results: for a viewer without intel.admin no channel hit or contradiction may name them either. */
  private readonly hiddenKeys = computed(() =>
    this.isAdmin()
      ? new Set<string>()
      : new Set((this.state().data?.results ?? []).filter((i) => i.sealed).map((i) => i.key)),
  );
  readonly channels = computed(() =>
    (this.state().data?.channels ?? []).map((c) => ({
      ...c,
      hits: c.hits.filter((h) => !this.hiddenKeys().has(h.key)),
    })),
  );
  readonly contradictions = computed(() =>
    (this.state().data?.contradictions ?? []).filter(
      (c) => !this.hiddenKeys().has(c.keyA) && !this.hiddenKeys().has(c.keyB),
    ),
  );
  readonly none = computed(() => {
    const r = this.state().data;
    return noRelevantPrecedent(r) || (!!r && this.items().length === 0);
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const q = qp.get('q');
    const kind = qp.get('subjectKind');
    const id = Number(qp.get('subjectId'));
    if (q) this.q.set(q.slice(0, 1000));
    if (kind && (RELATED_SUBJECT_KINDS as readonly string[]).includes(kind)) {
      this.subjectKind.set(kind as RelatedSubjectKind);
      if (Number.isInteger(id) && id > 0) this.subjectId.set(id);
    }
    const take = Number(qp.get('take'));
    if (Number.isInteger(take) && take >= 1 && take <= 50) this.take.set(take);
    if (!this.problems().length) this.run();
  }

  itemRoute(it: RelatedWorkItem): string | null {
    return relatedItemRoute(it);
  }

  probeConcepts(r: RelatedWorkResult): { dimension: string; values: string[] }[] {
    return Object.entries(r.probe?.concepts ?? {})
      .filter(([, v]) => v?.length)
      .map(([dimension, values]) => ({ dimension, values }));
  }

  submit(): void {
    this.touched.set(true);
    if (this.problems().length) return;
    const r = this.request();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: r.q,
        subjectKind: r.subjectKind,
        subjectId: r.subjectId,
        take: r.take === 10 ? null : r.take,
      },
      replaceUrl: true,
    });
    this.run();
  }

  run(): void {
    if (this.problems().length) return;
    this.state.set(LOADING);
    this.api.related(this.request()).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'Related work was refused.', () => false)),
      error: (e: unknown) => this.state.set(failureState(e, 'Related work failed.')),
    });
  }
}
