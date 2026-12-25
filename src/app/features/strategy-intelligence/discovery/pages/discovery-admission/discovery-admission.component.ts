import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DqResourcesComponent } from '../../components/dq-resources/dq-resources.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { BASIS_LABEL, asOfIso, basesOf, monthKey } from '../../model/discovery-logic';
import {
  BASIS_SHORT,
  WOULD_REFUSE,
  admissionState,
  asOfInput,
  basisState,
  modeHint,
  reservationState,
} from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryAdmission } from '../../types/discovery.types';

const RI = '/research-studio/intelligence';
const DQ = '/strategy-intelligence/discovery';

/**
 * One admission: why it was put in its queue and admitted or refused, the Revisit bases (each verified or failed with
 * the engine's evidence), the refusal and what it reserved — optionally AS IT STOOD at an instant (`?asOf=`: the engine
 * rewinds the reservation and echoes `asOfUtc`; an admission recorded later is hidden / not found). "Read now" re-reads
 * the record at the present; Refresh re-reads quietly (a failure keeps the record with a could-not-refresh bar).
 */
@Component({
  selector: 'app-discovery-admission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    DqResourcesComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    @if (id === null) {
      <p class="notice notice--warn invalid" role="alert" data-testid="dq-ad-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not an admission id.
        <a [routerLink]="dq + '/admissions'">All admissions</a>
      </p>
    } @else {
      <dq-state
        [state]="panel()"
        skeleton="facts"
        [count]="9"
        what="the admission"
        (retry)="load()"
      />
      @if (a(); as a) {
        <rk-page-shell
          [trail]="trail()"
          [eyebrow]="'Admission #' + a.id + ' · ' + a.queue + ' queue · ' + a.source"
          [title]="a.title"
          [lede]="lede()"
          [facts]="facts()"
          [factColumns]="4"
          [asOf]="a.asOfUtc ?? readAt()"
          [source]="a.asOfUtc ? 'the engine rewound the reservation to this instant' : 'read now'"
          [rail]="true"
          railLabel="Related records"
          testId="dq-ad"
        >
          <ng-container rkStatus>
            <span data-testid="dq-ad-decision"><rk-chip [state]="decision()" /></span>
            @if (a.wouldRefuse) {
              <rk-chip [state]="wouldRefuseChip" />
            }
            @if (asOf) {
              <rk-chip tone="warn" [label]="'Viewing as known at ' + stamp(asOf)" />
            }
          </ng-container>
          <ng-container rkActions>
            <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
            <details class="asof-pop">
              <summary class="btn btn-sm">Read as of…</summary>
              <form
                class="asof-form"
                (ngSubmit)="applyAsOf()"
                aria-label="Read the admission as of an instant"
              >
                <label>
                  As of (UTC)
                  <input
                    class="input"
                    type="datetime-local"
                    name="asOf"
                    [(ngModel)]="asOfInput"
                    data-testid="dq-ad-asof"
                  />
                </label>
                <button type="submit" class="btn btn-sm">Read as of</button>
              </form>
            </details>
            <button type="button" class="btn btn-sm" (click)="readNow()" data-testid="dq-ad-now">
              Read now
            </button>
          </ng-container>
          <div rkNotice>
            <dq-state [state]="ready" [stale]="stale()" [readAt]="readAt()" (retry)="load(true)" />
            @if (a.refusalReason) {
              <p class="notice notice--info" role="note" data-testid="dq-ad-refusal">
                <strong>Refused:</strong> {{ a.refusalReason }}
              </p>
            }
            @if (a.decision === 'Refused' && !a.questionId) {
              <p class="small muted">Refused before the question was created: nothing was spent.</p>
            }
          </div>

          <rk-section title="Why this queue" testId="dq-ad-why">
            <p class="reason" data-testid="dq-ad-classification">{{ a.classificationReason }}</p>
          </rk-section>

          @if (bases().length) {
            <rk-section
              title="Revisit bases"
              [count]="verifiedText()"
              countNoun="verified"
              hint="A Revisit is admitted only with at least one verified basis. Hover a basis for the engine's rule."
              [flush]="true"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Revisit bases table"
              >
                <table class="rk-table" data-testid="dq-ad-bases">
                  <caption class="sr-only">
                    Revisit bases, each verified or failed with its evidence
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Basis</th>
                      <th scope="col">State</th>
                      <th scope="col">Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (b of bases(); track b.basis) {
                      <tr [attr.data-testid]="'dq-ad-basis-' + b.basis">
                        <th scope="row" [attr.title]="rule(b.basis)">{{ short(b.basis) }}</th>
                        <td><rk-chip [state]="basis(b.verified)" size="sm" /></td>
                        <td class="wrap-cell">{{ b.evidence }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
          }

          <rk-section
            title="Reserved"
            [hint]="
              'Reservation ' +
              a.reservationState.toLowerCase() +
              ': what this admission holds on the ' +
              a.queue +
              ' queue until its investigation ends.'
            "
          >
            <dq-resources [r]="a.reserved" label="Reserved" testId="dq-ad-reserved" />
          </rk-section>

          <ng-container rkRail>
            <rk-section title="Related records">
              <ul class="rail-links" data-testid="dq-ad-related">
                <li>
                  <span class="k">Question</span>
                  @if (a.questionId) {
                    <a [routerLink]="[ri + '/questions', a.questionId]"
                      >question #{{ a.questionId }}</a
                    >
                  } @else {
                    <span class="muted"
                      >none —
                      {{ a.decision === 'Refused' ? 'refused at framing' : 'not sent' }}</span
                    >
                  }
                </li>
                <li>
                  <span class="k">Investigation</span>
                  @if (a.investigationId) {
                    <a [routerLink]="[ri + '/investigations', a.investigationId]"
                      >investigation #{{ a.investigationId }}</a
                    >
                  } @else {
                    <span class="muted">none</span>
                  }
                </li>
                @if (a.priorInvestigationId) {
                  <li>
                    <span class="k">Revisits</span>
                    <a [routerLink]="[ri + '/investigations', a.priorInvestigationId]"
                      >investigation #{{ a.priorInvestigationId }}</a
                    >
                  </li>
                  <li>
                    <span class="k">Revisit check</span>
                    <a
                      [routerLink]="dq + '/revisit-check'"
                      [queryParams]="{ prior: a.priorInvestigationId }"
                      >check re-asking #{{ a.priorInvestigationId }} now</a
                    >
                  </li>
                }
                <li>
                  <span class="k">Mandate</span>
                  @if (a.mandateId) {
                    <a [routerLink]="[ri + '/mandates', a.mandateId]">mandate #{{ a.mandateId }}</a>
                  } @else {
                    <span class="muted">none</span>
                  }
                </li>
                <li>
                  <span class="k">Programme</span>
                  @if (a.programmeId) {
                    <a
                      [routerLink]="[ri + '/programmes', a.programmeId]"
                      data-testid="dq-programme-link"
                      >programme #{{ a.programmeId }}</a
                    >
                  } @else {
                    <span class="muted">{{ a.mandateId ? 'outside a programme' : 'none' }}</span>
                  }
                </li>
                @if (a.investigationId) {
                  <li>
                    <span class="k">Charges</span>
                    <a
                      [routerLink]="dq + '/charges'"
                      [queryParams]="{ investigationId: a.investigationId, asOf: asOf }"
                      data-testid="dq-ad-charges"
                      >charges of investigation #{{ a.investigationId }}</a
                    >
                  </li>
                  <li>
                    <span class="k">Outcome</span>
                    <a
                      [routerLink]="dq + '/outcomes'"
                      [queryParams]="{ investigationId: a.investigationId, asOf: asOf }"
                      data-testid="dq-ad-outcome"
                      >outcome of investigation #{{ a.investigationId }}</a
                    >
                  </li>
                }
                <li>
                  <span class="k">Report</span>
                  <a
                    [routerLink]="[dq + '/reports/month', month(a.periodStartUtc)]"
                    [queryParams]="{ asOf: asOf }"
                    >{{ month(a.periodStartUtc) }} report</a
                  >
                </li>
              </ul>
            </rk-section>
          </ng-container>
        </rk-page-shell>
      }
    }
  `,
  styles: [
    `
      .reason {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .asof-pop {
        position: relative;
      }
      .asof-pop > summary {
        list-style: none;
        cursor: pointer;
      }
      .asof-pop > summary::-webkit-details-marker {
        display: none;
      }
      .asof-pop[open] .asof-form {
        position: absolute;
        right: 0;
        z-index: 5;
        margin-top: 4px;
        padding: 10px;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 8px;
        box-shadow: var(--rk-shadow, 0 4px 16px rgba(0, 0, 0, 0.12));
      }
    `,
  ],
})
export class DiscoveryAdmissionPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly ri = RI;
  readonly dq = DQ;
  readonly month = monthKey;
  readonly stamp = utcStamp;
  readonly wouldRefuseChip = WOULD_REFUSE;
  readonly basis = basisState;
  readonly ready: PanelState<unknown> = { status: 'ready', data: null, message: null };
  raw = '';
  id: number | null = null;
  asOf: string | null = null;
  asOfInput = '';
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly readAt = signal<string | null>(null);
  readonly state = signal<PanelState<DiscoveryAdmission>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly a = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly bases = computed(() => basesOf(this.a()?.bases));
  readonly verifiedText = computed(() => {
    const b = this.bases();
    return `${b.filter((x) => x.verified).length} of ${b.length}`;
  });
  readonly decision = computed(() => admissionState(this.a()?.decision));

  readonly trail = computed<RkCrumb[]>(() => {
    const a = this.a();
    const out: RkCrumb[] = [{ label: 'All admissions', route: DQ + '/admissions' }];
    if (!a) return out;
    if (a.questionId)
      out.push({
        kind: 'Question',
        label: `#${a.questionId}`,
        route: [RI + '/questions', a.questionId],
      });
    if (a.investigationId)
      out.push({
        kind: 'Investigation',
        label: `#${a.investigationId}`,
        route: [RI + '/investigations', a.investigationId],
      });
    if (a.priorInvestigationId)
      out.push({
        kind: 'Revisits',
        label: `#${a.priorInvestigationId}`,
        route: [RI + '/investigations', a.priorInvestigationId],
      });
    out.push({ kind: 'Admission', label: `#${a.id}` });
    return out;
  });

  readonly lede = computed(() => {
    const a = this.a();
    if (!a) return null;
    const what =
      a.decision === 'Admitted'
        ? 'admitted to'
        : a.decision === 'Refused'
          ? 'refused by'
          : 'classified into';
    return `This question was ${what} the ${a.queue} queue by the engine's rule (${a.mode} mode). ${modeHint(a.mode)}`;
  });

  readonly facts = computed<RkFact[]>(() => {
    const a = this.a();
    if (!a) return [];
    return [
      {
        label: 'Queue',
        value: a.queue,
        aside:
          a.declaredQueue && a.declaredQueue !== a.queue
            ? `declared ${a.declaredQueue}`
            : undefined,
      },
      { label: 'Decision', value: a.decision, state: admissionState(a.decision) },
      { label: 'Mode', value: a.mode },
      { label: 'Month', value: monthKey(a.periodStartUtc) },
      { label: 'Policy', value: `v${a.policyVersion}` },
      {
        label: 'Reservation',
        value: a.reservationState,
        state: reservationState(a.reservationState),
        testId: 'dq-ad-reservation',
      },
      {
        label: 'Reserved · settled',
        value:
          a.reservedAtUtc || a.settledAtUtc
            ? `${a.reservedAtUtc ? 'reserved ' + utcStamp(a.reservedAtUtc) : 'not reserved'}${a.settledAtUtc ? ' · settled ' + utcStamp(a.settledAtUtc) : ''}`
            : null,
        empty: 'not reserved',
      },
      {
        label: 'Mandate',
        value: a.mandateId ? `mandate #${a.mandateId}` : null,
        route: a.mandateId ? [RI + '/mandates', a.mandateId] : undefined,
        empty: 'none',
      },
      {
        label: 'Programme',
        value: a.programmeId ? `programme #${a.programmeId}` : null,
        route: a.programmeId ? [RI + '/programmes', a.programmeId] : undefined,
        empty: a.mandateId ? 'outside a programme' : 'none',
      },
      ...(a.wouldRefuseDispatch
        ? [{ label: 'Dispatch (Report mode)', value: a.wouldRefuseDispatch, wide: true } as RkFact]
        : []),
      { label: 'Actor', value: a.actor, mono: true },
      { label: 'Known', value: utcStamp(a.knownAtUtc) },
      {
        label: 'Read',
        value: a.asOfUtc
          ? `as it stood at ${utcStamp(a.asOfUtc)}`
          : `now (read ${utcStamp(this.readAt())})`,
        testId: 'dq-ad-asofutc',
      },
    ];
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    this.asOf = this.route.snapshot.queryParamMap.get('asOf');
    this.asOfInput = asOfInput(this.asOf);
    if (this.id !== null) this.load();
  }

  short(b: string): string {
    return BASIS_SHORT[b] ?? b;
  }

  rule(b: string): string {
    return BASIS_LABEL[b] ?? b;
  }

  applyAsOf(): void {
    this.asOf = asOfIso(this.asOfInput);
    void this.router.navigate([], { queryParams: { asOf: this.asOf }, replaceUrl: true });
    this.load();
  }

  /** Read the admission as it is now (drops `asOf`). */
  readNow(): void {
    this.asOf = null;
    this.asOfInput = '';
    void this.router.navigate([], { queryParams: { asOf: null }, replaceUrl: true });
    this.load();
  }

  load(quiet = false): void {
    if (this.id === null) return;
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.admission(this.id, this.asOf).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the admission.');
        if (keep && next.status !== 'ready') {
          this.stale.set(next.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.state.set(next);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<DiscoveryAdmission>(e, 'Could not load the admission.');
        if (keep) {
          this.stale.set(next.message ?? 'Could not load the admission.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
