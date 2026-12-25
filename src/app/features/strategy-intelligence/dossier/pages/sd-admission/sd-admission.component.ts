import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  shortSha,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { SdAdmissionViewComponent } from '../../components/sd-admission-view/sd-admission-view.component';
import {
  SdRailComponent,
  type SdHint,
  type SdRelated,
} from '../../components/sd-rail/sd-rail.component';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  RI_DEPLOYMENT,
  RI_QUESTION,
  discoveryLinks,
  envelopeOf,
  kvRows,
  machineJson,
  strategyLabel,
  stringsOf,
  withHidden,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyAdmission } from '../../types/dossier.types';

/**
 * One admission record version (`GET strategy-admissions/{id}`, smx.read): what this version said the strategy is (the
 * hypothesis as stated is the title), how it is judged (the behaviour envelope with units), what evidence was missing,
 * the gates, funding and evidence at admission as formatted tables (record ids linked; raw JSON behind
 * "Machine-readable"). The engine serves no as-of for a single record.
 */
@Component({
  selector: 'app-sd-admission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RefreshButtonComponent,
    SdAdmissionViewComponent,
    SdRailComponent,
    SdStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  template: `
    @if (state().data; as a) {
      <rk-page-shell
        [eyebrow]="
          'Admission record · v' + a.version + ' · ' + sourceWords(a.source) + ' · #' + a.id
        "
        [title]="a.hypothesis ? '“' + a.hypothesis + '”' : 'Hypothesis not stated'"
        [lede]="lede()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="readAt()"
        [source]="'strategy-admissions/' + a.id + ' · ' + a.builderVersion"
        [rail]="true"
        railLabel="Related records and what this means"
        titleTestId="sd-ad-title"
      >
        <ng-container rkStatus>
          <rk-chip [tone]="a.stage === 'Admitted' ? 'ok' : 'info'" [label]="a.stage" />
          @if (a.backfilled) {
            <span data-testid="sd-adm-backfilled"
              ><rk-chip
                tone="warn"
                label="Backfilled"
                hint="Reconstructed after the fact from what was recorded then."
            /></span>
          }
          @if (gapCount()) {
            <rk-chip
              tone="warn"
              [label]="gapCount() + (gapCount() === 1 ? ' evidence gap' : ' evidence gaps')"
            />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'strategies', a.strategyId]"
            data-testid="sd-ad-dossier"
            >Strategy dossier</a
          >
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'admissions']"
            [queryParams]="{ strategyId: a.strategyId }"
            data-testid="sd-ad-versions"
            >Every version</a
          >
        </ng-container>
        @if (stale(); as m) {
          <p rkNotice class="notice notice--warn" role="status" data-testid="sd-stale">
            <span
              >Could not refresh: {{ m }} Showing the record read at {{ stamp(readAt()) }}.</span
            >
          </p>
        }

        <rk-section
          title="What it is judged against"
          hint="The behaviour envelope, the evidence gaps and what would reopen it."
        >
          <app-sd-admission-view [admission]="a" [link]="false" [summary]="false" [detail]="true" />
        </rk-section>

        <rk-section
          title="Evidence at admission"
          [count]="evidence().length"
          countNoun="entries"
          [flush]="true"
          testId="sd-ad-evidence"
        >
          @if (evidence().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Evidence at admission table"
            >
              <table class="rk-table">
                <caption class="sr-only">Evidence at admission</caption>
                <thead>
                  <tr
                    ><th scope="col">Evidence</th><th scope="col">Value</th
                    ><th scope="col">Records</th></tr
                  >
                </thead>
                <tbody>
                  @for (e of evidence(); track e.label) {
                    <tr>
                      <th scope="row">{{ e.label }}</th>
                      <td>{{ e.text }}</td>
                      <td>
                        @for (l of e.links; track l.label) {
                          <a [routerLink]="l.route">{{ l.label }}</a>{{ $last ? '' : ', ' }}
                        } @empty {
                          <span class="muted">—</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sd-empty pad">No evidence document recorded with this version.</p>
          }
          <details class="sd-machine pad-x">
            <summary>Machine-readable</summary>
            <pre>{{ json(a.evidence) }}</pre>
          </details>
        </rk-section>

        <app-sd-rail rkRail [related]="related()" [hints]="hints()" testId="sd-ad-related">
          <rk-chip kind="fact" key="record" [label]="'#' + a.id" [mono]="true" />
          <rk-chip kind="fact" key="v" [label]="a.version" [mono]="true" />
          <rk-chip kind="fact" key="builder" [label]="a.builderVersion" [mono]="true" />
          @if (a.strategyConfigHash) {
            <rk-chip
              kind="fact"
              key="config"
              [label]="sha(a.strategyConfigHash)"
              [mono]="true"
              [hint]="a.strategyConfigHash"
            />
          }
          @if (envSource()) {
            <rk-chip kind="fact" key="envelope" [label]="envSource()" />
          }
          <rk-chip kind="fact" key="known" [label]="stamp(a.knownAtUtc)" />
        </app-sd-rail>
      </rk-page-shell>
    } @else {
      <div class="panel__head">
        <h2>Admission record #{{ id() }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-sd-state
        [state]="state()"
        skeleton="facts"
        [skeletonCount]="8"
        loadingLabel="Loading the admission record…"
        emptyText="The engine returned nothing for this record."
        (retry)="load()"
      />
    }
  `,
  styles: [
    `
      .pad {
        padding: 10px 14px;
      }
      .pad-x {
        padding: 0 14px 10px;
      }
    `,
  ],
})
export class SdAdmissionPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly json = machineJson;
  readonly sha = shortSha;
  readonly id = signal('');
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<StrategyAdmission>>(IDLE);
  readonly evidence = computed(() => kvRows(this.state().data?.evidence));
  readonly gapCount = computed(() => stringsOf(this.state().data?.evidenceGaps).length);
  readonly envSource = computed(() => {
    const a = this.state().data;
    return a ? (envelopeOf(a)?.source ?? '') : '';
  });

  readonly lede = computed(() => {
    const a = this.state().data;
    if (!a) return null;
    const e = envelopeOf(a);
    const judged = e?.usable
      ? 'Its reviews are judged against this version’s behaviour envelope.'
      : 'Its envelope is not usable, so a review of this version can only say insufficient evidence.';
    return `${a.hypothesis ? 'The hypothesis as an author stated it.' : 'No author stated a hypothesis; none is invented.'} ${judged}`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const a = this.state().data;
    if (!a) return [];
    return [
      {
        kind: 'Strategy',
        label: strategyLabel(a.strategyId, a.strategyName, a.strategySymbol, a.strategyNameState),
        route: ['/strategies', a.strategyId],
      },
      {
        kind: 'Dossier',
        label: a.strategyName ?? `#${a.strategyId}`,
        route: [DOSSIER_AREA, 'strategies', a.strategyId],
      },
      { kind: 'Admission', label: `v${a.version}` },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const a = this.state().data;
    if (!a) return [];
    const lineage = a.lineageRootStrategyId && a.lineageRootStrategyId !== a.strategyId;
    return [
      { label: 'Source', value: a.sourceDetail || spaced(a.source) },
      {
        label: 'Admitted',
        value: a.admittedAtUtc ? utcStamp(a.admittedAtUtc) : null,
        empty: 'candidate — not admitted',
      },
      { label: 'Hypothesis source', value: a.hypothesisSource, empty: 'not stated' },
      {
        label: 'Lineage root',
        value: lineage ? `#${a.lineageRootStrategyId}` : null,
        route: lineage ? ['/strategies', a.lineageRootStrategyId!] : undefined,
        empty: 'this strategy',
      },
      {
        label: 'Inherited trials',
        // Unknown is "unknown", never 0 (release fix).
        value: a.lineageTrialCount ?? null,
        unit: 'trials',
        empty: a.lineageTrialCountReason ? `unknown — ${a.lineageTrialCountReason}` : 'unknown',
        hint: 'Trials of the lineage that count against the deflated-Sharpe / PBO gates.',
      },
      {
        label: 'Rehabilitation',
        value: a.rehabilitationId ? `#${a.rehabilitationId}` : null,
        route: a.rehabilitationId
          ? [DOSSIER_AREA, 'rehabilitations', a.rehabilitationId]
          : undefined,
        empty: 'none',
      },
      {
        label: 'Configuration',
        value: a.strategyConfigHash ? shortSha(a.strategyConfigHash) : null,
        mono: true,
        hint: a.strategyConfigHash ?? undefined,
        empty: 'not recorded',
      },
      { label: 'Known', value: utcStamp(a.knownAtUtc), aside: a.builderVersion },
    ];
  });

  readonly related = computed<SdRelated[]>(() => {
    const a = this.state().data;
    if (!a) return [];
    const out: SdRelated[] = [
      {
        kind: 'Strategy',
        label: strategyLabel(a.strategyId, a.strategyName, a.strategySymbol, a.strategyNameState),
        route: ['/strategies', a.strategyId],
      },
      {
        kind: 'Dossier',
        label: a.strategyName ?? `#${a.strategyId}`,
        route: [DOSSIER_AREA, 'strategies', a.strategyId],
      },
      {
        kind: 'Other versions',
        label: 'Admission records of this strategy',
        route: [DOSSIER_AREA, 'admissions'],
        query: { strategyId: a.strategyId },
      },
      {
        kind: 'Reviews',
        label: 'Retirement reviews of this strategy',
        route: [DOSSIER_AREA, 'retirements'],
        query: { strategyId: a.strategyId },
      },
    ];
    if (a.rehabilitationId)
      out.push({
        kind: 'Rehabilitation',
        label: `#${a.rehabilitationId} (created this candidate)`,
        route: [DOSSIER_AREA, 'rehabilitations', a.rehabilitationId],
      });
    if (a.lineageRootStrategyId && a.lineageRootStrategyId !== a.strategyId)
      out.push({
        kind: 'Lineage root',
        label: `#${a.lineageRootStrategyId}`,
        route: [DOSSIER_AREA, 'strategies', a.lineageRootStrategyId],
      });
    for (const e of this.evidence())
      for (const l of e.links) out.push({ kind: 'Evidence', label: l.label, route: l.route });
    if (a.researchHandoffId)
      out.push({
        kind: 'Research handoff',
        label: `#${a.researchHandoffId}`,
        route: [RI_DEPLOYMENT],
      });
    if (a.researchQuestionId)
      out.push({
        kind: 'Research question',
        label: `#${a.researchQuestionId}`,
        route: [RI_QUESTION, a.researchQuestionId],
      });
    const discovery = discoveryLinks(a.discovery);
    for (const l of discovery)
      out.push({ kind: l.kind, label: l.label, route: l.route, query: l.queryParams });
    if (!discovery.length)
      out.push({
        kind: 'Discovery (SX-1)',
        label: 'none — the strategy did not come from the discovery queues',
      });
    return out;
  });

  readonly hints = computed<SdHint[]>(() => {
    const a = this.state().data;
    if (!a) return [];
    const e = envelopeOf(a);
    const out: SdHint[] = [];
    if (!e?.usable)
      out.push({
        tone: 'warn',
        text: 'Envelope not usable → any review of this version can only say insufficient evidence.',
      });
    if (a.backfilled)
      out.push({
        tone: 'warn',
        text: 'Backfilled: reconstructed from what was recorded then, not written at admission.',
      });
    if (this.gapCount())
      out.push({
        tone: 'warn',
        text: `${this.gapCount()} evidence gap(s) named — the record says what was missing instead of guessing.`,
      });
    if (!out.length)
      out.push({
        tone: 'ok',
        text: 'A usable envelope recorded at the time, with no evidence gap named.',
      });
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('admissions')
        .subscribe(() => !this.loading() && this.state().status === 'ready' && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  sourceWords(s: string): string {
    return spaced(s);
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such admission record id.' });
      return;
    }
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.admission(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = withHidden(
          envelopeState(r, 'The admission record could not be read.'),
          'admission record',
        );
        if (keep && next.status !== 'ready') return this.stale.set(next.message ?? 'no answer.');
        this.stale.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = withHidden(
          failureState<StrategyAdmission>(e, 'The admission record could not be read.'),
          'admission record',
        );
        if (keep) return this.stale.set(next.message ?? 'no answer.');
        this.state.set(next);
      },
    });
  }
}
