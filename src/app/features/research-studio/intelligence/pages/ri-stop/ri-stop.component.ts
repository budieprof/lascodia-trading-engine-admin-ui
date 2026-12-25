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
  duration,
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
  type RiRoute,
} from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { conclusionView, linkOf, refRoute, words } from '../../model/ri-stopping';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import type { ResearchStop } from '../../types/ri-stopping.types';

/**
 * One stop (`GET stops/{id}`, intel.read; a hidden stop reads `-14` like a missing one — "hidden from you or does not
 * exist"). Title = the narrowest conclusion the evidence supports; the SCIENTIFIC conclusion beside the OPERATIONAL
 * reason the work stopped (operational → "not assessed", never a rejection); the machine-readable reopening condition
 * (`ri-reopen/1`) and its progress as facts; scope, what remains open and the remaining authority; what it depends on;
 * the event log (event and processed times, linked subjects, the decision, woken investigations with the engine's link
 * state — engine 5381633de: a withheld one reads "hidden from you", never "not reopened") and the reopen history. A stop
 * reopens at most once, ever. Read only: research reopens on its own.
 */
@Component({
  selector: 'app-ri-stop',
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
      .lede strong {
        color: var(--text-primary);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .big {
        margin: 0 0 6px;
        font-size: 14px;
        font-weight: 650;
      }
      .m0 {
        margin: 0;
      }
      .side {
        margin: 6px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .h4 {
        margin: 12px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .refs {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
      }
      .mono {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        overflow-wrap: anywhere;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .w-text {
        min-width: 200px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="facts" [count]="6" label="Loading the stop…" />
        <rk-skeleton shape="table" [count]="4" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell
        [eyebrow]="'Stop #' + id()"
        [title]="'Stop #' + id()"
        [trail]="[
          { label: 'Research Intelligence', route: intel },
          { kind: 'Stops', label: 'All stops', route: [intel, 'stops'] },
          { kind: 'Stop', label: '#' + id() },
        ]"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          emptyText="The engine returned nothing for this stop."
          (retry)="load()"
        />
      </rk-page-shell>
    }

    @if (state().data; as d) {
      @let s = d.summary;
      @let c = conclusion()!;
      <rk-page-shell
        [eyebrow]="'Stop #' + s.id + ' · ' + situationLabel() + ' · rules ' + d.ruleVersion"
        [title]="title()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="readAt()"
        [source]="
          'engine stop record · recorded by ' + d.recordedBy + ' · stopped ' + stamp(s.stoppedAtUtc)
        "
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-stop-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-stop-status"
            ><rk-chip [state]="chip('stop', s.status)" [hint]="'Status: ' + s.status"
          /></span>
          <rk-chip [state]="chip('stopAction', s.action)" />
          <rk-chip
            [tone]="chip('conclusion', s.conclusion).tone"
            [label]="'Conclusion: ' + c.scientific"
          />
          @if (c.operational) {
            <rk-chip tone="neutral" [label]="'Stopped: ' + c.operational" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <p rkLede class="lede">
          @if (c.notAssessed) {
            The work stopped before the evidence was judged —
            <strong>this is not a rejection</strong>.
          } @else {
            The evidence decided this stop.
          }
          It reopens on its own when its condition is met (at most once, ever); nothing here waits
          for you.
        </p>

        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

        <div class="pair">
          <rk-section title="Scientific conclusion" testId="ri-stop-scientific">
            <p class="big">{{ c.scientific }}</p>
            @if (c.narrowest) {
              <p class="m0" data-testid="ri-stop-narrowest"
                >Narrowest conclusion: {{ c.narrowest }}</p
              >
            } @else {
              <p class="m0 muted">
                Not assessed: the work stopped before the evidence was judged. This is not a
                rejection.
              </p>
            }
          </rk-section>
          <rk-section title="Why the work stopped" testId="ri-stop-operational">
            @if (c.operational) {
              <p class="big">{{ c.operational }}</p>
              @if (d.operationalDetail) {
                <p class="m0">{{ d.operationalDetail }}</p>
              }
            } @else {
              <p class="m0">The evidence decided it (no operational interruption).</p>
            }
          </rk-section>
        </div>

        <rk-section
          title="Reopening condition"
          hint="The machine-readable condition (ri-reopen/1) and how close the stop is to it."
        >
          <p class="m0" data-testid="ri-stop-trigger-text">
            <rk-chip kind="fact" [label]="words(s.triggerKind)" size="sm" />
            {{ s.triggerText }}
          </p>
          <div class="h4">Condition</div>
          <div data-testid="ri-stop-trigger">
            <app-ri-doc-facts
              [doc]="d.trigger"
              [fields]="triggerFields"
              emptyText="No machine-readable condition recorded."
              rawLabel="As recorded (ri-reopen/1 document)"
            />
          </div>
          @if (hasKeys(d.triggerProgress)) {
            <div class="h4">Progress towards it</div>
            <div data-testid="ri-stop-progress">
              <app-ri-doc-facts [doc]="d.triggerProgress" rawLabel="As recorded (progress)" />
            </div>
          } @else {
            <p class="side">No progress recorded towards the condition yet.</p>
          }
          <div class="h4">Reopen history</div>
          <p class="m0" data-testid="ri-stop-reopen">
            @if (s.reopenedByEventKey) {
              Reopened by <code>{{ s.reopenedByEventKey }}</code>
              @switch (link(s.reopenedInvestigationId, s.reopenedInvestigationLink)) {
                @case ('linked') {
                  →
                  <a [routerLink]="[intel, 'investigations', s.reopenedInvestigationId]"
                    >investigation #{{ s.reopenedInvestigationId }}</a
                  >
                }
                @case ('withheld') {
                  →
                  <span class="muted" data-testid="ri-stop-reopened-withheld"
                    >an investigation hidden from you</span
                  >
                }
              }
            } @else if (d.supersededByStopId) {
              Superseded by
              <a [routerLink]="[intel, 'stops', d.supersededByStopId]"
                >stop #{{ d.supersededByStopId }}</a
              >
            } @else {
              Not reopened.
            }
          </p>
          @if (d.pendingEventKey) {
            <p class="side" data-testid="ri-stop-pending">
              Waiting for authority: <code>{{ d.pendingEventKey }}</code> met the condition; it
              reopens once an enabled, unpaused policy allows it.
            </p>
          }
        </rk-section>

        <div class="pair">
          <rk-section title="Scope">
            <app-ri-doc-facts
              [doc]="d.scope"
              [columns]="2"
              emptyText="No scope recorded."
              rawLabel="As recorded (scope)"
            />
          </rk-section>
          <rk-section title="What remains open">
            <app-ri-doc-facts
              [doc]="d.remainsOpen"
              [columns]="1"
              emptyText="Nothing recorded as open."
              rawLabel="As recorded (remains open)"
            />
          </rk-section>
        </div>

        <div class="pair">
          <rk-section title="Remaining authority" hint="What would still allow the stop to reopen.">
            <app-ri-doc-facts
              [doc]="d.remainingAuthority"
              [columns]="2"
              emptyText="No authority recorded."
              rawLabel="As recorded (authority)"
            />
          </rk-section>
          <rk-section
            title="Depends on"
            [count]="d.dependsOn.length"
            countNoun="records"
            hint="A change to any of these is evaluated against the stop."
          >
            @if (d.dependsOn.length) {
              <ul class="refs" data-testid="ri-stop-depends">
                @for (ref of d.dependsOn; track ref) {
                  <li>
                    @if (refLink(ref); as r) {
                      <a class="mono" [routerLink]="r.route" [queryParams]="r.query">{{ ref }}</a>
                    } @else {
                      <code>{{ ref }}</code>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="m0 muted">Nothing recorded.</p>
            }
          </rk-section>
        </div>

        <rk-section
          title="Facts the stop rests on"
          hint="The evidence whose digest is the stop's evidence version."
        >
          <app-ri-doc-facts
            [doc]="d.facts"
            emptyText="No facts recorded."
            rawLabel="As recorded (facts)"
          />
        </rk-section>

        <rk-section
          title="Event log"
          [count]="d.events.length"
          countNoun="events"
          hint="Every event evaluated against this stop, with the engine's decision."
          [flush]="d.events.length > 0"
        >
          @if (d.events.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Events evaluated against this stop"
            >
              <table class="rk-table" data-testid="ri-stop-events">
                <caption class="sr-only"> Every event evaluated against this stop </caption>
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Subject</th>
                    <th scope="col">Decision</th>
                    <th scope="col" class="w-text">Reason</th>
                    <th scope="col">Event (UTC)</th>
                    <th scope="col">Processed (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of d.events; track e.id) {
                    <tr [attr.data-testid]="'ri-stop-event-' + e.id">
                      <th scope="row">
                        @if (refLink(e.eventKey); as r) {
                          <a class="mono" [routerLink]="r.route" [queryParams]="r.query">{{
                            e.eventKey
                          }}</a>
                        } @else {
                          <code>{{ e.eventKey }}</code>
                        }
                      </th>
                      <td>{{ words(e.eventKind) }}</td>
                      <td>
                        @if (refLink(e.subjectRef); as r) {
                          <a class="mono" [routerLink]="r.route" [queryParams]="r.query">{{
                            e.subjectRef
                          }}</a>
                        } @else {
                          <code>{{ e.subjectRef }}</code>
                        }
                      </td>
                      <td>
                        <rk-chip
                          [tone]="chip('reopenDecision', e.decision).tone"
                          [label]="words(e.decision)"
                          size="sm"
                        />
                        @switch (link(e.wokenInvestigationId, e.wokenInvestigationLink)) {
                          @case ('linked') {
                            <div class="cell-sub">
                              woke
                              <a [routerLink]="[intel, 'investigations', e.wokenInvestigationId]"
                                >#{{ e.wokenInvestigationId }}</a
                              >
                            </div>
                          }
                          @case ('withheld') {
                            <div
                              class="cell-sub"
                              [attr.data-testid]="'ri-stop-woke-withheld-' + e.id"
                            >
                              woke an investigation hidden from you
                            </div>
                          }
                        }
                      </td>
                      <td>
                        {{ e.reason }}
                        @if (e.postedBy || e.postedReason) {
                          <!-- prettier-ignore -->
                          <div class="cell-sub" [attr.data-testid]="'ri-stop-event-posted-' + e.id">
                            posted by {{ e.postedBy ?? 'a person' }}@if (e.postedReason) {
                              : “{{ e.postedReason }}”
                            }
                          </div>
                        }
                      </td>
                      <td class="num">{{ stamp(e.eventAtUtc) }}</td>
                      <td class="num">{{ stamp(e.processedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No event evaluated yet"
              message="An event that touches what this stop depends on is evaluated against it on arrival."
            />
          }
        </rk-section>

        <ng-container rkRail>
          <app-ri-rail
            [related]="railLinks()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-stop"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiStopPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly route$ = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly words = words;
  readonly chip = riState;
  readonly link = linkOf;
  readonly triggerFields = [
    { key: 'schema', label: 'Schema', mono: true },
    { key: 'kind', label: 'Kind', format: (v: unknown) => words(String(v)) },
    { key: 'subjects', label: 'Subjects', wide: true },
  ];
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchStop>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

  readonly conclusion = computed(() => {
    const d = this.state().data;
    return d ? conclusionView(d.summary) : null;
  });

  readonly situationLabel = computed(
    () => riState('situation', this.state().data?.summary.situation).label,
  );

  readonly title = computed(() => {
    const c = this.conclusion();
    if (!c) return `Stop #${this.id()}`;
    if (c.narrowest) return c.narrowest;
    return c.operational ? `Not assessed — work stopped: ${c.operational}` : `Not assessed`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const s = this.state().data?.summary;
    if (!s) return [];
    return riTrail(
      [
        crumb('programme', s.programmeId),
        crumb('question', s.questionId),
        crumb('investigation', s.investigationId),
      ],
      { kind: 'stop', label: `#${s.id}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    return [
      {
        label: 'Reopen when',
        value: `${words(s.triggerKind)}: ${s.triggerText}`,
        wide: true,
      },
      {
        label: 'Last event',
        value: s.lastEventKey,
        aside: s.lastEventAtUtc ? utcStamp(s.lastEventAtUtc) : undefined,
        mono: true,
        route: s.lastEventKey ? (riRef(s.lastEventKey)?.route ?? undefined) : undefined,
        empty: 'none yet',
        testId: 'ri-stop-last-event',
      },
      {
        label: 'Waiting for authority',
        value: d.pendingEventKey,
        mono: true,
        empty: 'no',
      },
      {
        label: 'Evidence version',
        value: shortSha(s.evidenceVersion, 8),
        mono: true,
        hint: s.evidenceVersion,
        testId: 'ri-stop-evidence',
      },
      {
        label: 'Stopped',
        value: utcStamp(s.stoppedAtUtc),
        aside: `by ${d.recordedBy}`,
      },
      {
        label: 'Compute avoided',
        value: d.costAvoidedComputeSeconds === null ? null : duration(d.costAvoidedComputeSeconds),
        empty: 'not recorded',
      },
      { label: 'Rules', value: d.ruleVersion, mono: true },
      { label: 'Stop key', value: s.key, mono: true, empty: 'none' },
    ];
  });

  readonly railLinks = computed<RiRelated[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    const rows: (RiRelated | null)[] = [
      related('investigation', s.investigationId),
      related('question', s.questionId),
      related('programme', s.programmeId),
      related('finding', s.findingId),
      related('design', s.designRecordId),
    ];
    if (s.investigationId)
      rows.push({
        kind: 'Decision summary',
        label: `investigation:${s.investigationId}`,
        route: [INTEL, 'decisions', `investigation:${s.investigationId}`],
      });
    const reopened = linkOf(s.reopenedInvestigationId, s.reopenedInvestigationLink);
    if (reopened === 'linked')
      rows.push(related('investigation', s.reopenedInvestigationId, 'reopened by this stop'));
    else if (reopened === 'withheld')
      rows.push({ kind: 'Reopened investigation', label: '', withheld: true });
    if (d.supersededByStopId) rows.push(related('stop', d.supersededByStopId, 'supersedes this'));
    return relatedRows(rows);
  });

  readonly hints = computed<RiHint[]>(() => {
    const d = this.state().data;
    const c = this.conclusion();
    if (!d || !c) return [];
    const out: RiHint[] = [];
    if (c.notAssessed)
      out.push({
        tone: 'warn',
        text: `Stopped for an operational reason (${c.operational ?? 'not recorded'}): the science was not judged, so this is not a rejection.`,
      });
    else out.push({ tone: 'info', text: `The evidence decided it: ${c.scientific}.` });
    if (d.pendingEventKey)
      out.push({
        tone: 'warn',
        text: `${d.pendingEventKey} met the condition; it reopens once a policy allows it.`,
      });
    if (d.summary.status === 'Reopened')
      out.push({ tone: 'ok', text: 'Already reopened — a stop reopens at most once.' });
    else if (d.summary.status === 'Active')
      out.push({ tone: 'neutral', text: `Reopens when: ${d.summary.triggerText}.` });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    return [
      { key: 'record', label: `#${d.summary.id}`, mono: true },
      { key: 'rules', label: d.ruleVersion, mono: true },
      { key: 'evidence', label: shortSha(d.summary.evidenceVersion), mono: true },
      { key: 'by', label: d.recordedBy },
      { key: 'stopped', label: utcStamp(d.summary.stoppedAtUtc) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route$.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  hasKeys(v: unknown): boolean {
    return !!v && typeof v === 'object' && Object.keys(v as object).length > 0;
  }

  /** A reference key's console route (null = no page; never guessed). */
  refLink(ref: string): { route: RiRoute; query: Record<string, string | number> | null } | null {
    const r = riRef(ref);
    const route = r?.route ?? refRoute(ref);
    return route ? { route, query: r?.query ?? null } : null;
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such stop id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.stop(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The stop could not be read.');
        if (quiet && this.state().data && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The stop could not be read.');
          return;
        }
        this.refreshError.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const s = failureState<ResearchStop>(e, 'The stop could not be read.');
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
      },
    });
  }
}
