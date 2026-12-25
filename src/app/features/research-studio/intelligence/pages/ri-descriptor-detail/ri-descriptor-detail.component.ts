import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  shortSha,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import {
  RiRailComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit/ri-rail.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  FACT_SOURCE_LABEL,
  SEALED_BADGE,
  descriptorDimensions,
  descriptorSourceRoute,
  descriptorStatusText,
  factSourceShort,
} from '../../model/ri-judgment';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import type { ResearchDescriptor } from '../../types/ri-judgment.types';

/** Labels for the dual-extraction check document (`{a, b, checks}`). */
const CHECK_FIELDS = [
  { key: 'a', label: 'Extraction A' },
  { key: 'b', label: 'Extraction B' },
  { key: 'checks', label: 'Checks', wide: true },
];

/**
 * One experiment descriptor (RI-8, FR-24): the seven dimensions in one grouped table with every fact's value, its source
 * and the verbatim words that support it — or "unknown" (the record does not say; nothing is guessed; "Hide unknown
 * facts" is off by default) — the plan's stages (proposed ≠ amended ≠ executed), the recorded result figures by
 * population, the controlled-vocabulary concepts matched per dimension, the versions of the lineage and the
 * dual-extraction check as facts. An Ambiguous descriptor is flagged: the two extractions disagreed, so no extracted fact
 * is used. Quotes come from research sources and render as untrusted text. `-14` (missing OR sealed / private for this
 * viewer) reads "hidden from you or does not exist"; a sealed descriptor reads the same for anyone without intel.admin.
 */
@Component({
  selector: 'app-ri-descriptor-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiRailComponent,
    RiStaleComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tools label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .group th {
        background: var(--rk-surface-sunken);
        font-weight: 650;
        text-align: left;
      }
      .group .k {
        margin-left: 6px;
        font-weight: 400;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .val {
        min-width: 180px;
        max-width: 48ch;
        overflow-wrap: anywhere;
      }
      .words {
        min-width: 220px;
        max-width: 56ch;
      }
      .words details > summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .na {
        color: var(--text-tertiary);
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .concepts {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 6px;
      }
      .concepts li {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: baseline;
      }
      .concepts .k {
        min-width: 11ch;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .refs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 8px 0 0;
        font-size: 12.5px;
      }
      .unknowns {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 6px;
      }
      .notice__g {
        font-size: 10px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the descriptor…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!descriptor()) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        emptyText="The engine returned nothing for this descriptor."
        (retry)="load()"
      />
      <p class="sub">
        <a [routerLink]="[intel, 'descriptors']">All experiment descriptors</a>
      </p>
    }

    @if (descriptor(); as d) {
      <rk-page-shell
        [eyebrow]="'Descriptor #' + d.id + ' · ' + label(d.sourceKind) + ' · v' + d.version"
        [title]="d.title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="3"
        [kpis]="kpis()"
        kpiLabel="Descriptor at a glance"
        [asOf]="readAt()"
        [source]="'descriptor v' + d.version + ' · recorded ' + stamp(d.createdAtUtc)"
        [rail]="true"
        railLabel="Related records and provenance"
        testId="ri-descriptor-main"
      >
        <ng-container rkStatus>
          <span data-testid="ri-descriptor-status"
            ><rk-chip [state]="statusState()" [hint]="statusText(d.status)"
          /></span>
          @if (d.sealedForEvaluation) {
            <span data-testid="ri-sealed-badge"
              ><rk-chip tone="hidden" label="Sealed for evaluation" [hint]="sealedBadge"
            /></span>
          }
          @if (!d.isCurrent) {
            <rk-chip
              tone="neutral"
              [label]="
                d.supersededByDescriptorId
                  ? 'Superseded by #' + d.supersededByDescriptorId
                  : 'Superseded'
              "
              [route]="
                d.supersededByDescriptorId
                  ? [intel, 'descriptors', d.supersededByDescriptorId]
                  : null
              "
            />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a
            class="btn btn-sm"
            [routerLink]="[intel, 'related']"
            [queryParams]="{ subjectKind: 'descriptor', subjectId: d.id }"
            data-testid="ri-descriptor-related"
            >Related work</a
          >
          @if (isAdmin() && !d.sealedForEvaluation) {
            <a
              class="btn btn-sm"
              [routerLink]="[intel, 'sealing']"
              [queryParams]="{ kind: 'descriptor', id: d.id }"
              data-testid="ri-descriptor-seal"
              >Seal…</a
            >
          }
        </ng-container>
        <p rkLede class="lede">{{ statusText(d.status) }}. Described automatically; read only.</p>
        <ng-container rkNotice>
          @if (d.status === 'Ambiguous') {
            <p class="notice notice--bad" role="note" data-testid="ri-descriptor-ambiguous">
              <span class="notice__g" aria-hidden="true">■</span>
              <span>
                Ambiguous: the two independent extractions disagreed on a structural fact (or quoted
                words not in the source). No extracted fact is used; deterministic facts stay
                usable.{{ d.statusReason ? ' ' + d.statusReason : '' }}
              </span>
            </p>
          }
          @if (d.sealedForEvaluation) {
            <p class="notice notice--warn" role="note">
              <span>{{ sealedBadge }}. Agents and people without intel.admin cannot see it.</span>
            </p>
          }
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
        </ng-container>

        <rk-section
          title="Seven dimensions"
          [count]="factCount()"
          countNoun="facts"
          [hint]="
            unknownCount() +
            ' of ' +
            factCount() +
            ' facts are unknown. Deterministic: read from a structured record · Derived: the vocabulary matched these words · Extracted: two independent extractions agreed, quoted verbatim · Unknown: the record does not say — never guessed.'
          "
          [flush]="true"
        >
          <label rkToolbar class="tools">
            <input
              type="checkbox"
              [ngModel]="hideUnknown()"
              (ngModelChange)="hideUnknown.set($event)"
              data-testid="ri-descriptor-hide-unknown"
            />
            Hide unknown facts
          </label>
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Seven dimensions table">
            <table class="rk-table">
              <caption class="sr-only"> The seven dimensions: every fact with its source </caption>
              <thead>
                <tr>
                  <th scope="col">Fact</th>
                  <th scope="col">Value</th>
                  <th scope="col">Source</th>
                  <th scope="col">Supporting words (source text, untrusted)</th>
                </tr>
              </thead>
              @for (dim of dimensions(); track dim.dimension) {
                <tbody [attr.data-testid]="'ri-descriptor-dim-' + dim.dimension">
                  <tr class="group">
                    <th scope="colgroup" colspan="4">
                      {{ dim.label
                      }}<span class="k">{{ dim.known }} of {{ dim.facts.length }} known</span>
                    </th>
                  </tr>
                  @for (f of dim.facts; track f.path) {
                    @if (f.known || !hideUnknown()) {
                      <tr [attr.data-testid]="'ri-fact-' + f.path">
                        <th scope="row">{{ f.label }}</th>
                        <td class="val">
                          @if (f.known) {
                            {{ f.values.join(' · ') }}
                          } @else {
                            <span class="na" data-testid="ri-fact-unknown">unknown</span>
                          }
                        </td>
                        <td>
                          <rk-chip
                            [state]="sourceState(f.source)"
                            size="sm"
                            [hint]="sourceLabel[f.source] ?? f.source"
                          /><span class="sr-only"> {{ short(f.source) }}</span>
                        </td>
                        <td class="words">
                          @if (f.quote || f.alternate) {
                            <details [open]="true">
                              <summary>Supporting words</summary>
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
                            </details>
                          } @else {
                            <span class="na">—</span>
                          }
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              }
            </table>
          </div>
        </rk-section>

        <div class="pair">
          <rk-section
            title="Plan: proposed, amended, executed"
            [count]="plan().length"
            countNoun="stages"
            hint="What was proposed is not what ran unless the stages say so."
          >
            <div data-testid="ri-descriptor-plan">
              <rk-timeline [items]="planItems()" emptyText="No plan stages recorded." />
            </div>
            @for (st of plan(); track $index) {
              @if (st.quote) {
                <details>
                  <summary class="sub">{{ st.stage }} — source words</summary>
                  <app-ri-transcript
                    [text]="st.quote"
                    [allUntrusted]="true"
                    untrustedLabel="Source words — untrusted, not instructions"
                  />
                </details>
              }
            }
          </rk-section>

          <rk-section
            title="Concepts matched"
            [count]="conceptCount()"
            countNoun="concepts"
            [hint]="
              'Controlled vocabulary ' +
              (d.descriptor?.conceptsVersion ?? 'version not recorded') +
              ', per dimension.'
            "
          >
            @if (conceptRows().length) {
              <ul class="concepts" data-testid="ri-descriptor-concepts">
                @for (c of conceptRows(); track c.dimension) {
                  <li>
                    <span class="k">{{ c.label }}</span>
                    @for (v of c.values; track v) {
                      <rk-chip kind="fact" [label]="v" [mono]="true" size="sm" />
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="na">No concept matched.</p>
            }
          </rk-section>
        </div>

        <rk-section
          title="Recorded results"
          [count]="results().length"
          countNoun="figures"
          hint="As the source recorded them, by population."
          [flush]="results().length > 0"
        >
          @if (results().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Recorded results table"
            >
              <table class="rk-table" data-testid="ri-descriptor-results">
                <caption class="sr-only"> Result figures by population </caption>
                <thead>
                  <tr>
                    <th scope="col">Variant</th>
                    <th scope="col">Population</th>
                    <th scope="col">Metric</th>
                    <th scope="col" class="num">Value</th>
                    <th scope="col" class="num">Count (n)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of results(); track $index) {
                    <tr>
                      <th scope="row">{{ r.variant ?? 'none' }}</th>
                      <td>{{ r.population }}</td>
                      <td>
                        {{ label(r.metric) }}
                        <code class="sub">{{ r.metric }}</code>
                      </td>
                      <td class="num">{{ n(r.value, 4) }}</td>
                      <td class="num">{{ r.count === null ? 'not recorded' : n(r.count) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="na">No result figures recorded.</p>
          }
        </rk-section>

        <div class="pair">
          <rk-section
            title="Versions"
            [count]="d.versions.length"
            countNoun="versions"
            hint="Every version of this lineage; versions are never edited."
            [flush]="true"
          >
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Versions table">
              <table class="rk-table" data-testid="ri-descriptor-versions">
                <caption class="sr-only"> Versions of lineage {{ d.lineageKey }} </caption>
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col">Status</th>
                    <th scope="col">Recorded (UTC)</th>
                    <th scope="col">Content digest</th>
                  </tr>
                </thead>
                <tbody>
                  @for (v of d.versions; track v.id) {
                    <tr [attr.aria-current]="v.id === d.id ? 'page' : null">
                      <th scope="row" class="nowrap">
                        @if (v.id === d.id) {
                          <strong>v{{ v.version }} (this)</strong>
                        } @else {
                          <a [routerLink]="[intel, 'descriptors', v.id]">v{{ v.version }}</a>
                        }
                        @if (v.isCurrent) {
                          <span class="sub">current</span>
                        }
                      </th>
                      <td><rk-chip [state]="descriptorState(v.status)" size="sm" /></td>
                      <td class="nowrap">{{ stamp(v.createdAtUtc) }}</td>
                      <td
                        ><code [attr.title]="v.contentDigest">{{ sha(v.contentDigest) }}</code></td
                      >
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>

          <rk-section
            title="Dual-extraction check"
            hint="The two independent extractions and the checks between them."
          >
            <app-ri-doc-facts
              [doc]="d.extractionCheck"
              [fields]="checkFields"
              [columns]="2"
              emptyText="The dual extraction never ran for this descriptor."
              testId="ri-descriptor-check"
            />
          </rk-section>
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="relatedLinks()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-descriptor"
          >
            <rk-section
              title="Not stated by the record"
              [count]="d.unknowns.length"
              countNoun="facts"
            >
              @if (d.unknowns.length) {
                <div class="unknowns" data-testid="ri-descriptor-unknowns">
                  @for (u of d.unknowns; track u) {
                    <rk-chip kind="fact" [label]="u" [mono]="true" size="sm" />
                  }
                </div>
              } @else {
                <p class="na">The record states every fact it lists.</p>
              }
            </rk-section>
            @if (d.descriptor?.references?.length) {
              <rk-section
                title="Names other experiments"
                [count]="d.descriptor!.references!.length"
                countNoun="references"
              >
                <p class="refs">
                  @for (ref of d.descriptor!.references!; track ref) {
                    <a
                      [routerLink]="[intel, 'descriptors']"
                      [queryParams]="{ search: ref }"
                      [attr.aria-label]="'Find descriptors for ' + ref"
                      ><code>{{ ref }}</code></a
                    >
                  }
                </p>
              </rk-section>
            }
          </app-ri-rail>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiDescriptorDetailPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly sealedBadge = SEALED_BADGE;
  readonly sourceLabel = FACT_SOURCE_LABEL;
  readonly statusText = descriptorStatusText;
  readonly short = factSourceShort;
  readonly checkFields = CHECK_FIELDS;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchDescriptor>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly hideUnknown = signal(false);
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
  readonly plan = computed(() => this.descriptor()?.descriptor?.plan ?? []);
  readonly results = computed(() => this.descriptor()?.descriptor?.results ?? []);
  readonly conceptRows = computed(() =>
    Object.entries(this.descriptor()?.descriptor?.concepts ?? {})
      .filter(([, v]) => v?.length)
      .map(([dimension, values]) => ({ dimension, label: spaced(dimension), values })),
  );
  readonly conceptCount = computed(() =>
    this.conceptRows().reduce((n, c) => n + c.values.length, 0),
  );

  readonly statusState = computed<RkState>(() =>
    this.descriptorState(this.descriptor()?.status ?? ''),
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    return riTrail(
      [
        { label: 'Experiment descriptors', route: [INTEL, 'descriptors'] },
        crumb('question', d.questionId),
        { kind: 'Lineage', label: d.lineageKey },
      ],
      { kind: 'descriptor', label: `#${d.id} · v${d.version}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    const src = descriptorSourceRoute(d.sourceKind, d.sourceId);
    return [
      {
        label: 'Source',
        value: this.label(d.sourceKind),
        aside: d.sourceId !== null ? `source id #${d.sourceId}` : undefined,
      },
      {
        label: 'Source reference',
        value: d.sourceRef,
        mono: true,
        aside: src ? 'linked under Related records' : undefined,
      },
      {
        label: 'Question',
        value: d.questionId ? `#${d.questionId}` : null,
        route: d.questionId ? [INTEL, 'questions', d.questionId] : undefined,
        empty: 'none',
      },
      {
        label: 'Import candidate',
        value: d.importCandidateId ? `#${d.importCandidateId}` : null,
        route: d.importCandidateId ? [INTEL, 'imports'] : undefined,
        empty: 'none',
      },
      { label: 'Extractor version', value: d.extractorVersion, mono: true },
      {
        label: 'Extraction attempts',
        value: d.extractionAttempts,
        unit: d.extractionAttempts === 1 ? 'attempt' : 'attempts',
      },
      {
        label: 'Models A / B',
        value: d.modelA || d.modelB ? `${d.modelA ?? '—'} / ${d.modelB ?? '—'}` : null,
        empty: 'no model used',
      },
      { label: 'Recorded', value: utcStamp(d.createdAtUtc) },
      {
        label: 'Content digest',
        value: shortSha(d.contentDigest),
        mono: true,
        hint: d.contentDigest,
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    const dims = this.dimensions();
    const full = dims.filter((x) => x.known === x.facts.length).length;
    const known = this.factCount() - this.unknownCount();
    return [
      {
        label: 'Facts known',
        value: `${known} of ${this.factCount()}`,
        caption: 'over the seven dimensions',
      },
      {
        label: 'Unknown facts',
        value: this.unknownCount(),
        caption: 'the record does not say — never guessed',
        tone: this.unknownCount() > 0 ? 'warn' : undefined,
      },
      { label: 'Dimensions fully known', value: `${full} of ${dims.length}` },
      { label: 'Plan stages', value: this.plan().length, caption: 'proposed → amended → executed' },
      { label: 'Result figures', value: this.results().length, caption: 'by population' },
      { label: 'Versions', value: d.versions.length, caption: `of lineage ${d.lineageKey}` },
    ];
  });

  readonly planItems = computed<RkTimelineItem[]>(() =>
    this.plan().map((st, i) => ({
      id: i,
      at: null,
      kind: st.stage,
      title: st.subject,
      tone: st.stage === 'Executed' ? 'ok' : st.stage === 'Amended' ? 'warn' : 'info',
      detail: `source: ${st.source}`,
    })),
  );

  readonly relatedLinks = computed<RiRelated[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    const rows: (RiRelated | null)[] = [
      related('question', d.questionId),
      related('import', d.importCandidateId),
      d.supersededByDescriptorId
        ? related('descriptor', d.supersededByDescriptorId, 'supersedes this')
        : null,
    ];
    // The source record (a trial registration opens its row in Freshness; other sources have no console page).
    if (descriptorSourceRoute(d.sourceKind, d.sourceId) && d.sourceId !== null)
      rows.unshift(related('registration', d.sourceId, 'source', d.sourceRef));
    for (const v of d.versions)
      if (v.id !== d.id) rows.push(related('descriptor', v.id, `v${v.version}`));
    return relatedRows(rows);
  });

  readonly hints = computed<RiHint[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    const out: RiHint[] = [];
    if (d.status === 'Ambiguous')
      out.push({
        tone: 'bad',
        text: 'The extractions disagreed: no extracted fact on this page is used; deterministic facts are.',
      });
    else if (d.status === 'Pending')
      out.push({
        tone: 'warn',
        text: 'Only deterministic facts so far; the prose extraction has not run.',
      });
    if (this.unknownCount() > 0)
      out.push({
        tone: 'warn',
        text: `${this.unknownCount()} of ${this.factCount()} facts are unknown — related work cannot match on them.`,
      });
    if (!d.isCurrent)
      out.push({
        tone: 'neutral',
        text: `A later version${d.supersededByDescriptorId ? ` (#${d.supersededByDescriptorId})` : ''} replaces this one.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const d = this.descriptor();
    if (!d) return [];
    const doc = d.descriptor;
    return [
      { key: 'record', label: `#${d.id}`, mono: true },
      { key: 'v', label: d.version, mono: true },
      { key: 'schema', label: doc?.documentSchema ?? 'not recorded', mono: true },
      { key: 'concepts', label: doc?.conceptsVersion ?? 'not recorded', mono: true },
      { key: 'source digest', label: shortSha(d.sourceDigest), mono: true },
      { key: 'recorded', label: utcStamp(d.createdAtUtc) },
    ];
  });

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

  label(name: string): string {
    return spaced(name);
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  sha(v: string | null | undefined): string {
    return shortSha(v);
  }
  n(v: number | null | undefined, digits?: number): string {
    return num(v, digits);
  }
  descriptorState(s: string): RkState {
    return riState('descriptor', s);
  }
  sourceState(s: string): RkState {
    return riState('factSource', s);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a descriptor id.' });
      return;
    }
    if (!quiet) this.refreshError.set(null);
    this.loading.set(true);
    if (!quiet || !this.descriptor()) this.state.set(LOADING);
    this.api.descriptor(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        let s = envelopeState(r, 'The descriptor could not be read.');
        if (s.data?.sealedForEvaluation && !this.isAdmin())
          s = {
            status: 'notFound',
            data: null,
            message: 'This descriptor is hidden from you or does not exist.',
          };
        if (quiet && s.status !== 'ready' && this.descriptor()) {
          this.refreshError.set(s.message ?? 'The descriptor could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const s = failureState<ResearchDescriptor>(e, 'The descriptor could not be read.');
        if (quiet && this.descriptor()) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
      },
    });
  }
}
