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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  RiDocFactsComponent,
  RiRailComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import {
  INTEL,
  crumb,
  related,
  relatedRows,
  riRef,
  riTrail,
  type RiRelated,
} from '../../model/ri-links';
import { hiddenOrMissing, hiddenText, levelLabel } from '../../model/ri-logic';
import { boundaryRows, boundaryStrategyNote, boundaryVerdict } from '../../model/ri-method';
import { riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { BoundaryCheck } from '../../types/ri-method.types';

/** The engine's link state (gaps/ri) for one of the check's links: `withheld` reads "hidden from you", never a missing row. */
function linkedOrWithheld(
  kind: string,
  id: number | null,
  state: string | undefined,
): RiRelated | null {
  if (state === 'withheld')
    return { kind: kindLabel(kind), label: 'hidden from you', withheld: true };
  return related(kind, id);
}

function kindLabel(kind: string): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/**
 * One fact per research link the check names, worded from the engine's link state: linked = the record, `withheld` = "hidden
 * from you", `none` = "none". An older engine without the fields sends nothing here (the rail keeps its wording).
 */
export function boundaryLinkFacts(
  b: Pick<
    BoundaryCheck,
    | 'questionId'
    | 'confirmationId'
    | 'handoffId'
    | 'strategyId'
    | 'questionLink'
    | 'confirmationLink'
    | 'handoffLink'
    | 'strategyLink'
  >,
): RkFact[] {
  const out: RkFact[] = [];
  const add = (label: string, kind: string, id: number | null, state: string | undefined) => {
    if (state === undefined) return;
    const testId = `ri-bcd-link-${kind}`;
    if (state === 'withheld') out.push({ label, value: 'hidden from you', testId });
    else if (state === 'none' || id === null) out.push({ label, value: 'none', testId });
    else out.push({ label, value: `#${id}`, route: related(kind, id)?.route ?? undefined, testId });
  };
  add('Question', 'question', b.questionId, b.questionLink);
  add('Confirmation', 'confirmation', b.confirmationId, b.confirmationLink);
  add('Handoff', 'handoff', b.handoffId, b.handoffLink);
  add('Strategy', 'strategy', b.strategyId, b.strategyLink);
  return out;
}

/**
 * One boundary check (`GET boundary-checks/{id}`, intel.read; `-14` = hidden from the viewer or missing, feat/ri 16180fd31 —
 * "hidden from you or does not exist"): title = the verdict; the six rechecks as a stepper in the engine's order — the
 * failed premise flagged "this premise stopped the step", the checks after it "not reached" —; the authority it ran under
 * (run / step / role, mandate and version, policy version, effective level), the premise and baseline digests and the
 * premises that changed since the confirmation crossing; the premises read as facts (verbatim under "As recorded"). The
 * strategy link states only what the check knows (release fix 2026-12-22: "created as a Paused draft" only for a Crossed
 * handoff, `boundaryStrategyNote`). Re-reads on a `boundary.*` push. Read only.
 */
@Component({
  selector: 'app-ri-boundary-check',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiDocFactsComponent,
    RiRailComponent,
    RiStaleComponent,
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
      .steps {
        list-style: none;
        margin: 0;
        padding: 0;
        counter-reset: step;
      }
      .steps > li {
        position: relative;
        display: grid;
        grid-template-columns: 22px minmax(0, 1fr);
        gap: 4px 10px;
        padding: 8px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .steps > li:first-child {
        border-top: 0;
      }
      .steps > li::before {
        counter-increment: step;
        content: counter(step);
        width: 20px;
        height: 20px;
        border-radius: 50%;
        display: inline-grid;
        place-items: center;
        font-size: 10.5px;
        font-weight: 700;
        color: var(--text-secondary);
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
      }
      .steps > li.passed::before {
        content: '✓';
        color: var(--rk-tone-ok);
      }
      .steps > li.failed::before {
        content: '■';
        color: var(--rk-tone-bad);
        border-color: var(--rk-tone-bad);
      }
      /* A tone RULE, not a tint: the row's own chips are already tinted, and a tint under a tint left their text below
         4.5:1 (axe color-contrast). */
      .steps > li.stopped {
        box-shadow: inset 3px 0 0 var(--rk-tone-bad);
        border-radius: 8px;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
      }
      .head strong {
        font-weight: 650;
      }
      .detail {
        grid-column: 2;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .m0 {
        margin: 0;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="facts" [count]="6" label="Loading the boundary check…" />
        <rk-skeleton shape="table" [count]="6" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell
        [eyebrow]="'Boundary check #' + id()"
        [title]="'Boundary check #' + id()"
        [trail]="baseTrail()"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          emptyText="The engine returned nothing for this check."
          (retry)="load()"
        />
      </rk-page-shell>
    }
    @if (state().data; as b) {
      <rk-page-shell
        [eyebrow]="'Boundary check #' + b.id + ' · ' + b.boundary + ' · rule ' + b.ruleVersion"
        [title]="verdict(b)"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="readAt()"
        [source]="'checked ' + stamp(b.checkedAtUtc) + ' · ' + b.ruleVersion"
        [rail]="true"
        testId="ri-bcd-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-bcd-outcome"
            ><rk-chip [state]="chip('boundaryOutcome', b.outcome)" [hint]="'Outcome: ' + b.outcome"
          /></span>
          @if (b.stopCheck) {
            <rk-chip tone="bad" [label]="'Stopped at ' + b.stopCheck" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede" data-testid="ri-bcd-verdict">
          {{ verdict(b) }} The engine re-read six premises under a lock before the step; this record
          is what it saw.
        </p>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />

        <rk-section
          title="The six rechecks"
          hint="In the engine's order; after the first failure the rest are not reached."
        >
          <ol class="steps" data-testid="ri-bcd-checks" aria-label="The six rechecks, in order">
            @for (c of rows(); track c.name) {
              <li
                [attr.data-testid]="'ri-bcd-check-' + c.name"
                [class.passed]="c.state === 'passed'"
                [class.failed]="c.state === 'failed'"
                [class.stopped]="c.stopped"
              >
                <div class="head">
                  <strong>{{ c.name }}</strong>
                  <span
                    [class.tone-ok]="c.state === 'passed'"
                    [class.tone-bad]="c.state === 'failed'"
                    [class.tone-muted]="c.state === 'not reached'"
                    ><rk-chip
                      [tone]="
                        c.state === 'passed' ? 'ok' : c.state === 'failed' ? 'bad' : 'neutral'
                      "
                      [label]="c.state"
                      size="sm"
                  /></span>
                  @if (c.stopped) {
                    <rk-chip tone="bad" label="this premise stopped the step" size="sm" />
                  }
                </div>
                @if (c.detail) {
                  <span class="detail">{{ c.detail }}</span>
                }
              </li>
            }
          </ol>
        </rk-section>

        <rk-section title="The premises read" hint="What the engine re-read for the six checks.">
          <div data-testid="ri-bcd-premises">
            <app-ri-doc-facts
              [doc]="b.premises ?? null"
              [columns]="2"
              emptyText="The premises were not sent with this record."
              rawLabel="As recorded (premises)"
            />
          </div>
        </rk-section>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-bcd"
          >
            @if (b.strategyId) {
              <rk-section title="Strategy">
                <p class="m0">
                  <a [routerLink]="['/strategies', b.strategyId]" data-testid="ri-bcd-strategy"
                    >Strategy #{{ b.strategyId }}</a
                  >
                  @if (strategyNote(b); as note) {
                    <span class="small muted" data-testid="ri-bcd-strategy-note">({{ note }})</span>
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
export class RiBoundaryCheckPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly chip = riState;
  readonly verdict = boundaryVerdict;
  readonly strategyNote = boundaryStrategyNote;
  readonly id = signal(0);
  readonly state = signal<PanelState<BoundaryCheck>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly rows = computed(() => (this.state().data ? boundaryRows(this.state().data!) : []));

  readonly baseTrail = computed<RkCrumb[]>(() =>
    riTrail(
      [{ kind: 'Decision boundary', label: 'All checks', route: [INTEL, 'boundary-checks'] }],
      { kind: 'boundarycheck', label: `#${this.id()}` },
    ),
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const b = this.state().data;
    if (!b) return this.baseTrail();
    return riTrail(
      [
        { kind: 'Decision boundary', label: 'All checks', route: [INTEL, 'boundary-checks'] },
        crumb('question', b.questionId),
        crumb('run', b.agentRunId),
      ],
      { kind: 'boundarycheck', label: `#${b.id}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const b = this.state().data;
    if (!b) return [];
    const subject = riRef(b.subjectRef);
    return [
      {
        label: 'Subject',
        value: b.subjectRef,
        mono: true,
        route: subject?.route ?? undefined,
      },
      {
        label: 'Agent run',
        value: `#${b.agentRunId}`,
        aside: `step #${b.agentStepId} · ${b.agentRole}`,
        route: [INTEL, 'agents', b.agentRunId],
      },
      {
        label: 'Mandate',
        value: `#${b.mandateId}`,
        aside: `version ${b.mandateVersion}`,
        route: [INTEL, 'mandates', b.mandateId],
      },
      { label: 'Policy', value: `version ${b.policyVersion}` },
      { label: 'Effective level', value: levelLabel(b.effectiveLevel) },
      { label: 'Checked', value: utcStamp(b.checkedAtUtc) },
      {
        label: 'Premise digest',
        value: shortSha(b.premiseDigest),
        mono: true,
        hint: b.premiseDigest,
      },
      {
        label: 'Baseline digest',
        value: b.baselineDigest ? shortSha(b.baselineDigest) : null,
        mono: true,
        hint: b.baselineDigest ? `${b.baselineDigest} — the confirmation crossing` : undefined,
        aside: b.baselineDigest ? 'the confirmation crossing' : undefined,
        empty: 'none (not a handoff)',
      },
      {
        label: 'Changed premises',
        value: b.changedPremises.length ? b.changedPremises.join(', ') : 'none',
        testId: 'ri-bcd-changed',
      },
      {
        label: 'Stopped at',
        value: b.stopCheck,
        aside: b.reason ?? undefined,
        empty: 'not stopped',
      },
      ...boundaryLinkFacts(b),
    ];
  });

  readonly links = computed<RiRelated[]>(() => {
    const b = this.state().data;
    if (!b) return [];
    const rows: (RiRelated | null)[] = [
      linkedOrWithheld('question', b.questionId, b.questionLink),
      related('run', b.agentRunId, b.agentRole),
      related('mandate', b.mandateId, `v${b.mandateVersion}`),
      related('registration', b.registrationId),
      linkedOrWithheld('confirmation', b.confirmationId, b.confirmationLink),
      linkedOrWithheld('handoff', b.handoffId, b.handoffLink),
    ];
    if (b.confirmationId)
      rows.push({
        kind: 'Checks of this confirmation',
        label: `confirmation #${b.confirmationId}`,
        route: [INTEL, 'boundary-checks'],
        query: { confirmationId: b.confirmationId },
      });
    if (b.strategyId || b.strategyLink === 'withheld')
      rows.push(linkedOrWithheld('strategy', b.strategyId, b.strategyLink));
    return relatedRows(rows);
  });

  readonly hints = computed<RiHint[]>(() => {
    const b = this.state().data;
    if (!b) return [];
    const out: RiHint[] = [];
    if (b.outcome === 'Stopped')
      out.push({
        tone: 'bad',
        text: `The ${b.stopCheck ?? 'failed'} premise stopped the step; nothing irreversible ran.`,
      });
    else if (b.outcome === 'Crossed')
      out.push({ tone: 'ok', text: 'Every premise held; the irreversible step ran exactly once.' });
    else if (b.outcome === 'Replayed')
      out.push({
        tone: 'info',
        text: 'A repeated request answered from the record; nothing new ran.',
      });
    if (b.changedPremises.length)
      out.push({
        tone: 'warn',
        text: `Changed since the confirmation crossing: ${b.changedPremises.join(', ')}.`,
      });
    return out;
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const b = this.state().data;
    if (!b) return [];
    return [
      { key: 'record', label: `#${b.id}`, mono: true },
      { key: 'rule', label: b.ruleVersion, mono: true },
      { key: 'checked', label: utcStamp(b.checkedAtUtc) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity
        .changes('boundary')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: hiddenText('boundary check') });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.boundaryCheck(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = hiddenOrMissing(
          envelopeState(r, 'The boundary check could not be read.'),
          'boundary check',
        );
        if (quiet && this.state().data && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The boundary check could not be read.');
          return;
        }
        this.refreshError.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const s = hiddenOrMissing(
          failureState<BoundaryCheck>(e, 'The boundary check could not be read.'),
          'boundary check',
        );
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
      },
    });
  }
}
