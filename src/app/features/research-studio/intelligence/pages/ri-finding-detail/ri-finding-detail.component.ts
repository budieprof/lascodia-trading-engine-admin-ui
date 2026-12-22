import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { evidenceLabel, evidenceTone, prettyJson, typedMatches } from '../../model/ri-logic';
import { linkGraph, relationGroups } from '../../model/ri-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import type {
  DisposeFindingRequest,
  FindingNumberInput,
  NumberRole,
  ResearchComputation,
  ResearchFinding,
  ResearchLink,
  ResearchVerifierReport,
} from '../../types/ri.types';

type DisposeAction = DisposeFindingRequest['action'];
type Pending = { kind: 'dispose'; action: DisposeAction } | { kind: 'supersede' };

interface NumberRow {
  label: string;
  value: number | null;
  unit: string;
  reference: string;
  population: string;
  role: NumberRole;
}

interface SupersedeDraft {
  statement: string;
  interpretation: string;
  limits: string;
  reopenCondition: string;
  recommendation: string;
  confidence: string;
  numbers: NumberRow[];
}

const DISPOSE_TEXT: Record<DisposeAction, { title: string; message: string; confirm: string }> = {
  invalidate: {
    title: 'Invalidate this finding',
    message:
      'The finding becomes Invalidated and every finding that depends on it is flagged. It stays readable with your reason.',
    confirm: 'Invalidate',
  },
  dispute: {
    title: 'Dispute this finding',
    message:
      'Your objection is recorded beside the finding. The rules still assign its evidence state; a deciding test may follow.',
    confirm: 'Dispute',
  },
  reaffirm: {
    title: 'Reaffirm this finding',
    message:
      'Records that you checked the finding and agree with it. Its evidence state is unchanged.',
    confirm: 'Reaffirm',
  },
};

/**
 * One finding (engine wave A2): the statement and its scope, the evidence state the RULES assigned with their verdict
 * trace (never the LLM's), every number split into verified (each bound to a deterministic computation the reader can
 * open) and suppressed (unverified, excluded from recommendations), dependency flags, versions, and the links graph
 * (contradictions highlighted). Optional human actions (intel.review — research never waits for them): dispose
 * (invalidate needs the typed word) and supersede with a corrected version.
 */
@Component({
  selector: 'app-ri-finding-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      .graph {
        width: 100%;
        max-width: 22rem;
        height: auto;
      }
      .graph line {
        stroke: var(--border);
        stroke-width: 1.5;
      }
      .graph line.contra {
        stroke: var(--loss, #c62828);
        stroke-width: 2.5;
        stroke-dasharray: 5 3;
      }
      .graph circle {
        fill: var(--bg-primary, #fff);
        stroke: var(--accent, #2563eb);
        stroke-width: 1.5;
      }
      .graph circle.center {
        fill: var(--accent, #2563eb);
      }
      .graph circle.contra {
        stroke: var(--loss, #c62828);
      }
      .graph text {
        font-size: 9px;
        fill: currentColor;
      }
      .num-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
        gap: 4px;
        align-items: end;
        margin-bottom: 6px;
      }
    `,
  ],
  template: `
    <p class="small">
      <a routerLink="/research-studio/intelligence/findings">← Findings</a>
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-finding-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    <app-rs-panel-state [state]="shownState()" (retry)="load()" />

    @if (finding(); as f) {
      <section class="panel" aria-labelledby="ri-finding-h" data-testid="ri-finding-main">
        <div class="panel__head">
          <h2 id="ri-finding-h">
            Finding #{{ f.id }} <span class="muted small">v{{ f.version }}</span>
          </h2>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </div>
        @if (f.sealedForEvaluation) {
          <p class="notice notice--warn" role="note" data-testid="ri-sealed-badge">
            <span
              >Sealed for evaluation — visible only to intel.admin. Agents and other people cannot
              see it, and it is counted nowhere else.</span
            >
          </p>
        }
        @if (!f.isCurrent) {
          <p class="notice notice--warn" role="status">
            <span>
              This is an earlier version.
              @if (f.supersededByFindingId) {
                Superseded by
                <a
                  [routerLink]="['/research-studio/intelligence/findings', f.supersededByFindingId]"
                  >finding #{{ f.supersededByFindingId }}</a
                >.
              }
            </span>
          </p>
        }
        <p data-testid="ri-finding-statement">{{ f.statement }}</p>
        @if (f.interpretation) {
          <p class="small"><strong>Interpretation:</strong> {{ f.interpretation }}</p>
        }
        <dl class="kv">
          <dt>Evidence state</dt>
          <dd [class]="'tone-' + evidenceTone(f.evidenceState)" data-testid="ri-finding-state">
            {{ evidenceLabel(f.evidenceState) }}
          </dd>
          <dt>Question</dt>
          <dd>
            <a [routerLink]="['/research-studio/intelligence/questions', f.questionId]"
              >question #{{ f.questionId }}</a
            >
          </dd>
          <dt>Dependencies</dt>
          <dd [class]="f.dependencyStatus === 'Flagged' ? 'tone-bad' : 'tone-ok'">
            {{ f.dependencyStatus }}
          </dd>
          @if (f.invalidatedReason) {
            <dt>Invalidated because</dt>
            <dd class="tone-bad">{{ f.invalidatedReason }}</dd>
          }
          <dt>Confidence</dt>
          <dd>{{ f.confidence ?? '—' }}</dd>
          <dt>Limits</dt>
          <dd>{{ f.limits ?? '—' }}</dd>
          <dt>Reopen when</dt>
          <dd>{{ f.reopenCondition ?? '—' }}</dd>
          <dt>Recommendation</dt>
          <dd data-testid="ri-finding-recommendation">
            {{ f.recommendation ?? '—' }}
            @if (f.recommendation && !f.recommendationUsable) {
              <div class="tone-warn small">
                Not usable: it rests on unverified numbers or an unsettled evidence state.
              </div>
            }
          </dd>
          <dt>Recorded</dt>
          <dd>{{ f.createdAtUtc | date: 'd MMM y, HH:mm' }} by {{ f.createdByActor }}</dd>
          <dt>Identity keys</dt>
          <dd>
            @for (k of keys(f); track k) {
              <a
                class="pill"
                [routerLink]="['/research-studio/intelligence/findings']"
                [queryParams]="{ q: k }"
                >{{ k }}</a
              >
              {{ ' ' }}
            } @empty {
              —
            }
          </dd>
        </dl>
        <details>
          <summary>Scope</summary>
          <pre class="pre">{{ pretty(f.scope) }}</pre>
        </details>
      </section>

      <section class="panel" aria-labelledby="ri-finding-rule-h" data-testid="ri-finding-rule">
        <h3 id="ri-finding-rule-h">Why this evidence state</h3>
        <p class="muted small">
          Assigned by rules from the verified numbers and the declared decision rule, never by the
          LLM.
        </p>
        @if (f.evidenceRule; as rule) {
          <p>
            {{ rule.explanation }} <span class="muted small">({{ rule.rule }})</span>
          </p>
          @if (rule.criteria.length) {
            <div class="tbl-wrap">
              <table class="tbl">
                <caption class="sr-only">
                  Decision rule criteria and outcomes
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Criterion</th>
                    <th scope="col">Rule</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of rule.criteria; track c.label) {
                    <tr>
                      <th scope="row">{{ c.label }}</th>
                      <td>
                        <code>{{ c.op }} {{ c.threshold }}</code>
                      </td>
                      <td
                        [class]="
                          c.outcome === 'pass'
                            ? 'tone-ok'
                            : c.outcome === 'fail'
                              ? 'tone-bad'
                              : 'tone-warn'
                        "
                      >
                        {{ c.outcome }}
                      </td>
                      <td class="small">{{ c.detail }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        } @else {
          <p class="muted">No rule trace recorded for this version.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-finding-num-h">
        <h3 id="ri-finding-num-h">Numbers</h3>
        <h4>Verified ({{ verified().length }})</h4>
        @if (verified().length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-finding-verified">
              <caption class="sr-only">
                Verified numbers
              </caption>
              <thead>
                <tr>
                  <th scope="col">Label</th>
                  <th scope="col">Value</th>
                  <th scope="col">Role</th>
                  <th scope="col">Population</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                @for (n of verified(); track n.id) {
                  <tr>
                    <th scope="row">{{ n.label }}</th>
                    <td class="tone-ok">{{ n.value }}{{ n.unit ? ' ' + n.unit : '' }}</td>
                    <td>{{ n.role }}</td>
                    <td class="small">{{ n.population ?? '—' }}</td>
                    <td>
                      @if (n.computationId) {
                        <button
                          type="button"
                          class="link-btn"
                          [attr.data-testid]="'ri-finding-comp-' + n.computationId"
                          [attr.aria-label]="
                            'Open computation ' + n.computationId + ' for ' + n.label
                          "
                          (click)="openComputation(n.computationId)"
                        >
                          computation #{{ n.computationId }}
                        </button>
                      } @else if (n.reference) {
                        <code>{{ n.reference }}</code>
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">No verified numbers.</p>
        }
        <h4>Suppressed — unverified, excluded from recommendations ({{ suppressed().length }})</h4>
        @if (suppressed().length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-finding-suppressed">
              <caption class="sr-only">
                Suppressed numbers
              </caption>
              <thead>
                <tr>
                  <th scope="col">Label</th>
                  <th scope="col">Claimed value</th>
                  <th scope="col">Why suppressed</th>
                  <th scope="col">Computation</th>
                </tr>
              </thead>
              <tbody>
                @for (n of suppressed(); track n.id) {
                  <tr>
                    <th scope="row">{{ n.label }}</th>
                    <td class="tone-warn">
                      <s>{{ n.value }}{{ n.unit ? ' ' + n.unit : '' }}</s> unverified
                    </td>
                    <td class="small">{{ n.suppressionReason ?? '—' }}</td>
                    <td>
                      @if (n.computationId) {
                        <button
                          type="button"
                          class="link-btn"
                          (click)="openComputation(n.computationId)"
                        >
                          #{{ n.computationId }}
                        </button>
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">None suppressed.</p>
        }
        @if (computationId(); as cid) {
          <div
            class="panel"
            role="region"
            [attr.aria-label]="'Computation ' + cid"
            data-testid="ri-finding-computation"
          >
            <div class="panel__head">
              <h4>Computation #{{ cid }}</h4>
              <button
                type="button"
                class="btn btn-sm"
                (click)="computationId.set(null)"
                aria-label="Close computation"
              >
                ×
              </button>
            </div>
            <app-rs-panel-state [state]="computation()" (retry)="openComputation(cid)" />
            @if (computation().data; as c) {
              <dl class="kv">
                <dt>Kind</dt>
                <dd>{{ c.kind }}</dd>
                <dt>Inputs digest</dt>
                <dd>
                  <code>{{ c.inputsDigest }}</code>
                </dd>
                <dt>Service</dt>
                <dd>
                  {{ c.serviceVersion }} · {{ c.computedBy }} ·
                  {{ c.computedAtUtc | date: 'd MMM y, HH:mm' }}
                </dd>
              </dl>
              <details open>
                <summary>Result</summary>
                <pre class="pre">{{ pretty(c.result) }}</pre>
              </details>
              <details>
                <summary>Inputs</summary>
                <pre class="pre">{{ pretty(c.inputs) }}</pre>
              </details>
            }
          </div>
        }
        @if (f.verifierReportId) {
          <p>
            <button
              type="button"
              class="link-btn"
              data-testid="ri-finding-verifier"
              (click)="openVerifier(f.verifierReportId)"
            >
              Verifier report #{{ f.verifierReportId }}
            </button>
          </p>
          @if (verifierOpen()) {
            <app-rs-panel-state [state]="verifier()" (retry)="openVerifier(f.verifierReportId)" />
            @if (verifier().data; as v) {
              <div class="panel" data-testid="ri-finding-verifier-report">
                <p>
                  {{ v.verified }} verified, {{ v.suppressed }} suppressed,
                  {{ v.identifiers }} identifiers, {{ v.executionClaims }} execution claims ·
                  {{ v.serviceVersion }}
                </p>
                <details>
                  <summary>Claims</summary>
                  <pre class="pre">{{ pretty(v.claims) }}</pre>
                </details>
              </div>
            }
          }
        }
      </section>

      <section class="panel" aria-labelledby="ri-finding-links-h">
        <h3 id="ri-finding-links-h">Links</h3>
        <app-rs-panel-state
          [state]="links()"
          emptyText="No links recorded."
          (retry)="loadLinks()"
        />
        @if (groups().length) {
          <div class="grid2">
            <svg
              class="graph"
              [attr.viewBox]="'0 0 ' + graph().width + ' ' + graph().height"
              role="img"
              [attr.aria-label]="graph().summary"
              data-testid="ri-finding-graph"
            >
              @for (e of graph().edges; track e.key) {
                <line
                  [attr.x1]="e.x1"
                  [attr.y1]="e.y1"
                  [attr.x2]="e.x2"
                  [attr.y2]="e.y2"
                  [class.contra]="e.contradicts"
                />
              }
              @for (n of graph().nodes; track n.key) {
                <circle
                  [attr.cx]="n.x"
                  [attr.cy]="n.y"
                  [attr.r]="n.center ? 10 : 7"
                  [class.center]="n.center"
                  [class.contra]="n.contradicts"
                />
                <text [attr.x]="n.x" [attr.y]="n.y + 20" text-anchor="middle">{{ n.label }}</text>
              }
            </svg>
            <div data-testid="ri-finding-relations">
              @for (g of groups(); track g.relation) {
                <h4 [class.tone-bad]="g.contradicts">
                  {{ g.relation }}{{ g.contradicts ? ' — contradicting evidence' : '' }} ({{
                    g.items.length
                  }})
                </h4>
                <ul class="plain">
                  @for (r of g.items; track r.linkId) {
                    <li [class.untrusted]="g.contradicts">
                      {{ r.direction === 'out' ? 'this →' : '← ' }}
                      @if (r.target.route; as route) {
                        <a [routerLink]="route">{{ r.target.text }}</a>
                      } @else {
                        {{ r.target.text }}
                      }
                      @if (r.note) {
                        <span class="muted small">— {{ r.note }}</span>
                      }
                      <span class="muted small">by {{ r.createdByActor }}</span>
                    </li>
                  }
                </ul>
              }
            </div>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-finding-flags-h">
        <h3 id="ri-finding-flags-h">Dependency flags</h3>
        @if (f.flags.length) {
          <ul class="plain" data-testid="ri-finding-flags">
            @for (fl of f.flags; track fl.id) {
              <li [class]="fl.clearedAtUtc ? 'tone-muted' : 'tone-bad'">
                <strong>{{ fl.clearedAtUtc ? 'Cleared' : 'Open' }}</strong> — {{ fl.sourceKind }}
                <code>{{ fl.sourceKey }}</code>: {{ fl.reason }}
                <span class="small"
                  >(path {{ fl.path }}, {{ fl.raisedAtUtc | date: 'd MMM y' }})</span
                >
                @if (fl.clearedReason) {
                  — cleared: {{ fl.clearedReason }}
                }
              </li>
            }
          </ul>
        } @else {
          <p class="muted">No dependency flags.</p>
        }
        <h3>Versions</h3>
        <ul class="plain">
          @for (v of f.versions; track v.id) {
            <li>
              @if (v.id === f.id) {
                <strong>v{{ v.version }} (this)</strong>
              } @else {
                <a [routerLink]="['/research-studio/intelligence/findings', v.id]"
                  >v{{ v.version }}</a
                >
              }
              —
              <span [class]="'tone-' + evidenceTone(v.evidenceState)">{{
                evidenceLabel(v.evidenceState)
              }}</span>
              {{ v.isCurrent ? '(current)' : '' }}
            </li>
          }
        </ul>
      </section>

      <section class="panel" aria-labelledby="ri-finding-act-h">
        <h3 id="ri-finding-act-h">Optional review</h3>
        <p class="muted small">
          Optional — research never waits for it. The rules still assign the evidence state.
        </p>
        @if (canReview()) {
          <div class="row">
            <button
              type="button"
              class="btn"
              data-testid="ri-finding-dispute"
              (click)="ask({ kind: 'dispose', action: 'dispute' })"
            >
              Dispute…
            </button>
            <button
              type="button"
              class="btn"
              data-testid="ri-finding-reaffirm"
              (click)="ask({ kind: 'dispose', action: 'reaffirm' })"
            >
              Reaffirm…
            </button>
            <button
              type="button"
              class="btn btn-danger"
              data-testid="ri-finding-invalidate"
              (click)="ask({ kind: 'dispose', action: 'invalidate' })"
            >
              Invalidate…
            </button>
            @if (f.isCurrent) {
              <button
                type="button"
                class="btn"
                data-testid="ri-finding-supersede"
                (click)="startSupersede(f)"
              >
                Supersede with a corrected version…
              </button>
            }
          </div>
          @if (draft(); as d) {
            <form
              class="panel"
              (submit)="$event.preventDefault(); reviewSupersede()"
              data-testid="ri-finding-supersede-form"
            >
              <h4>Corrected version</h4>
              <p class="muted small">
                Every number is re-verified: one not bound to a computation or field reference is
                suppressed.
              </p>
              <label class="col">
                Statement ({{ d.statement.trim().length }}/4000, required)
                <textarea
                  rows="3"
                  maxlength="4000"
                  [(ngModel)]="d.statement"
                  name="statement"
                  data-testid="ri-sup-statement"
                ></textarea>
              </label>
              <label class="col">
                Interpretation
                <textarea rows="2" [(ngModel)]="d.interpretation" name="interpretation"></textarea>
              </label>
              <div class="grid2">
                <label class="col"
                  >Confidence <input class="input" [(ngModel)]="d.confidence" name="confidence"
                /></label>
                <label class="col"
                  >Limits <input class="input" [(ngModel)]="d.limits" name="limits"
                /></label>
                <label class="col"
                  >Reopen when <input class="input" [(ngModel)]="d.reopenCondition" name="reopen"
                /></label>
                <label class="col"
                  >Recommendation
                  <input class="input" [(ngModel)]="d.recommendation" name="recommendation"
                /></label>
              </div>
              <h4>Numbers</h4>
              @for (n of d.numbers; track $index; let i = $index) {
                <fieldset class="num-row">
                  <legend class="sr-only">Number {{ i + 1 }}</legend>
                  <label class="col"
                    >Label <input class="input" [(ngModel)]="n.label" [name]="'nl' + i"
                  /></label>
                  <label class="col"
                    >Value
                    <input class="input" type="number" [(ngModel)]="n.value" [name]="'nv' + i"
                  /></label>
                  <label class="col"
                    >Unit <input class="input" [(ngModel)]="n.unit" [name]="'nu' + i"
                  /></label>
                  <label class="col">
                    Reference
                    <input
                      class="input"
                      [(ngModel)]="n.reference"
                      [name]="'nr' + i"
                      placeholder="computation:7001"
                    />
                  </label>
                  <label class="col"
                    >Population <input class="input" [(ngModel)]="n.population" [name]="'np' + i"
                  /></label>
                  <label class="col">
                    Role
                    <select [(ngModel)]="n.role" [name]="'nrole' + i">
                      <option value="Observed">Observed</option>
                      <option value="Calculated">Calculated</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    class="btn btn-sm"
                    [attr.aria-label]="'Remove number ' + (i + 1)"
                    (click)="removeNumber(i)"
                  >
                    Remove
                  </button>
                </fieldset>
              }
              <div class="row">
                <button type="button" class="btn btn-sm" (click)="addNumber()">Add a number</button>
              </div>
              @for (pr of supersedeProblems(); track pr) {
                <p class="tone-bad small">{{ pr }}</p>
              }
              <div class="row">
                <button type="button" class="btn btn-secondary" (click)="draft.set(null)">
                  Cancel
                </button>
                <button
                  type="submit"
                  class="btn btn-primary"
                  [disabled]="supersedeProblems().length > 0"
                  data-testid="ri-sup-review"
                >
                  Review and send…
                </button>
              </div>
            </form>
          }
        } @else {
          <p class="muted small">Reviewing findings needs <code>intel.review</code>.</p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="
        pending()?.kind === 'dispose' && $any(pending()).action === 'invalidate'
          ? 'danger'
          : 'primary'
      "
      [max]="2000"
      [problems]="dialogProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (needsTyped()) {
        <app-typed-confirm word="INVALIDATE" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiFindingDetailPageComponent implements OnInit {
  private readonly api = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchFinding>>(IDLE);
  readonly isAdmin = computed(() => this.auth.hasPermission('intel.admin'));
  /** Defence in depth (FR-26): a sealed finding never renders for a viewer without intel.admin. */
  /** A sealed record reaching a viewer without intel.admin reads exactly like the engine's -14 (missing or invisible). */
  readonly shownState = computed<PanelState<unknown>>(() => {
    const s = this.state();
    return s.data?.sealedForEvaluation && !this.isAdmin()
      ? { status: 'notFound', data: null, message: 'Finding not found.' }
      : s;
  });
  readonly finding = computed(() => {
    const f = this.state().data;
    return f && (!f.sealedForEvaluation || this.isAdmin()) ? f : null;
  });
  readonly loading = signal(false);
  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly verified = computed(() =>
    (this.finding()?.numbers ?? []).filter((n) => n.status !== 'Suppressed'),
  );
  readonly suppressed = computed(() =>
    (this.finding()?.numbers ?? []).filter((n) => n.status === 'Suppressed'),
  );

  readonly computationId = signal<number | null>(null);
  readonly computation = signal<PanelState<ResearchComputation>>(IDLE);
  readonly verifierOpen = signal(false);
  readonly verifier = signal<PanelState<ResearchVerifierReport>>(IDLE);

  readonly links = signal<PanelState<ResearchLink[]>>(IDLE);
  readonly groups = computed(() => relationGroups(this.links().data ?? [], 'Finding', this.id()));
  readonly graph = computed(() => linkGraph(this.groups(), `Finding #${this.id()}`));

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  readonly draft = signal<SupersedeDraft | null>(null);
  /** Re-evaluated on every change detection pass: the draft object is edited in place by ngModel. */
  readonly supersedeProblems = () => {
    const d = this.draft();
    if (!d) return [];
    const p: string[] = [];
    const st = d.statement.trim();
    if (!st) p.push('Give the corrected statement.');
    if (st.length > 4000) p.push('The statement is longer than 4000 characters.');
    d.numbers.forEach((n, i) => {
      if (!n.label.trim()) p.push(`Number ${i + 1}: give a label.`);
      if (n.value === null || n.value === undefined || !Number.isFinite(Number(n.value)))
        p.push(`Number ${i + 1}: give a value.`);
    });
    return p;
  };

  readonly needsTyped = computed(() => {
    const p = this.pending();
    return p?.kind === 'dispose' && p.action === 'invalidate';
  });
  readonly dialogProblems = computed(() =>
    this.needsTyped() && !typedMatches(this.typed(), 'INVALIDATE')
      ? ['Type INVALIDATE to confirm.']
      : [],
  );
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    return p.kind === 'dispose'
      ? DISPOSE_TEXT[p.action].title
      : 'Supersede with the corrected version';
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    return p.kind === 'dispose'
      ? DISPOSE_TEXT[p.action].message
      : 'A new version is written and verified; this one stays readable as Superseded and its dependents are flagged.';
  });
  readonly dialogConfirm = computed(() => {
    const p = this.pending();
    return p?.kind === 'dispose' ? DISPOSE_TEXT[p.action].confirm : 'Supersede';
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((m) => {
      const id = Number(m.get('id'));
      this.id.set(id);
      this.draft.set(null);
      this.computationId.set(null);
      this.verifierOpen.set(false);
      this.load();
      this.loadLinks();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('findings').subscribe(() => {
        if (!this.pending() && !this.draft()) this.load(true);
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  keys(f: ResearchFinding): string[] {
    return (f.identityKeys ?? '').split(/\s+/).filter(Boolean);
  }

  pretty(v: unknown): string {
    return prettyJson(v) || '—';
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a finding id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.finding()) this.state.set(LOADING);
    this.api.finding(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The finding could not be read.');
        if (quiet && s.status !== 'ready' && this.finding()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.finding()) return;
        this.state.set(failureState(e, 'The finding could not be read.'));
      },
    });
  }

  loadLinks(): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) return;
    this.links.set(LOADING);
    this.api.links('Finding', id).subscribe({
      next: (r) => this.links.set(envelopeState(r, 'The links could not be read.')),
      error: (e: unknown) => {
        this.links.set(failureState(e, 'The links could not be read.'));
      },
    });
  }

  openComputation(id: number): void {
    this.computationId.set(id);
    this.computation.set(LOADING);
    this.api.computation(id).subscribe({
      next: (r) => this.computation.set(envelopeState(r, 'The computation could not be read.')),
      error: (e: unknown) =>
        this.computation.set(failureState(e, 'The computation could not be read.')),
    });
  }

  openVerifier(id: number): void {
    this.verifierOpen.set(true);
    this.verifier.set(LOADING);
    this.api.verifierReport(id).subscribe({
      next: (r) => this.verifier.set(envelopeState(r, 'The verifier report could not be read.')),
      error: (e: unknown) =>
        this.verifier.set(failureState(e, 'The verifier report could not be read.')),
    });
  }

  startSupersede(f: ResearchFinding): void {
    this.draft.set({
      statement: f.statement,
      interpretation: f.interpretation ?? '',
      limits: f.limits ?? '',
      reopenCondition: f.reopenCondition ?? '',
      recommendation: f.recommendation ?? '',
      confidence: f.confidence ?? '',
      numbers: f.numbers
        .filter((n) => n.status !== 'Suppressed')
        .map((n) => ({
          label: n.label,
          value: n.value,
          unit: n.unit ?? '',
          reference: n.reference ?? (n.computationId ? `computation:${n.computationId}` : ''),
          population: n.population ?? '',
          role: (n.role === 'Calculated' ? 'Calculated' : 'Observed') as NumberRole,
        })),
    });
  }

  addNumber(): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({
      ...d,
      numbers: [
        ...d.numbers,
        { label: '', value: null, unit: '', reference: '', population: '', role: 'Observed' },
      ],
    });
  }

  removeNumber(i: number): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, numbers: d.numbers.filter((_, k) => k !== i) });
  }

  reviewSupersede(): void {
    if (this.supersedeProblems().length) return;
    this.ask({ kind: 'supersede' });
  }

  ask(p: Pending): void {
    this.dialogError.set(null);
    this.typed.set('');
    this.pending.set(p);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.pending();
    const id = this.id();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    if (p.kind === 'dispose') {
      this.api.disposeFinding(id, { action: p.action, reason }).subscribe({
        next: (r) =>
          this.answered(
            r,
            (state) => `Finding ${p.action}d; evidence state now ${evidenceLabel(state)}.`,
          ),
        error: (e: unknown) => this.failed(e),
      });
      return;
    }
    const d = this.draft();
    if (!d) return;
    const numbers: FindingNumberInput[] = d.numbers.map((n) => ({
      label: n.label.trim(),
      value: Number(n.value),
      unit: n.unit.trim() || null,
      reference: n.reference.trim() || null,
      population: n.population.trim() || null,
      role: n.role,
    }));
    const opt = (s: string) => s.trim() || null;
    this.api
      .supersedeFinding(id, {
        statement: d.statement.trim(),
        interpretation: opt(d.interpretation),
        scope: this.finding()?.scope ?? null,
        limits: opt(d.limits),
        reopenCondition: opt(d.reopenCondition),
        recommendation: opt(d.recommendation),
        confidence: opt(d.confidence),
        numbers,
        reason,
      })
      .subscribe({
        next: (r) =>
          this.answered(r, (newId) => {
            this.draft.set(null);
            void this.router.navigate(['/research-studio/intelligence/findings', newId]);
            return `Superseded: finding #${newId} is the current version.`;
          }),
        error: (e: unknown) => this.failed(e),
      });
  }

  private answered<T>(r: ResponseData<T>, done: (data: T) => string): void {
    this.busy.set(false);
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.pending.set(null);
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return;
    }
    if (!r.status || r.data === null) {
      this.dialogError.set(r.message ?? 'The change was refused.');
      return;
    }
    this.pending.set(null);
    this.notice.set({ tone: 'ok', text: done(r.data) });
    this.load(true);
  }

  private failed(e: unknown): void {
    this.busy.set(false);
    this.dialogError.set(writeFailure(e, 'The change was refused.').message);
  }
}
