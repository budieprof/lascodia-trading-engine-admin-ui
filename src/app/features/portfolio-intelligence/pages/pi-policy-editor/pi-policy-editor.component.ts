import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, forkJoin, merge, of, switchMap, catchError, map } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { appStorage } from '@core/storage/app-storage';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { DiffViewComponent } from '@features/research-studio/components/diff-view/diff-view.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import {
  diffLines,
  mergeThreeWay,
  type MergeResult,
} from '@features/research-studio/model/text-diff';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piAccountRoute, piRoute, tradingRoute } from '../../model/pi-routes';
import { PiPolicyDiagnosticsComponent } from '../../components/pi-policy-diagnostics/pi-policy-diagnostics.component';
import { invalidationText } from '../../components/pi-policy-diff/pi-policy-diff.component';
import { PiPolicyRevisionsComponent } from '../../components/pi-policy-revisions/pi-policy-revisions.component';
import { PiPolicyVisualComponent } from '../../components/pi-policy-visual/pi-policy-visual.component';
import {
  FREEZE_WORD,
  RETIRE_WORD,
  SAVE_NEVER_LIVE,
  STAGE_LABEL,
  canFreeze,
  canRetire,
  clearDraft,
  errorCount,
  isEditable,
  isHttpConflict,
  newPolicySource,
  offsetOf,
  policyStatusState,
  proveRoundTrip,
  readDraft,
  saveDraft,
  saveOutcome,
  statusTone,
  unsafeDiagnostics,
  unsafeRule,
  type PolicyDraftRecovery,
} from '../../model/pi-author';
import { positiveId, typedBlocked, typedWordProblems, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import { PiAuthorApiService, idempotencyKey } from '../../services/pi-author-api.service';
import type {
  PolicyDiagnostic,
  PolicyIdRegistry,
  PolicySaveResult,
  PolicySourceOnlyNode,
  PolicyValidationDto,
  PolicyVisualEdit,
  PolicyVisualModel,
  PortfolioPolicyDto,
} from '../../types/pi-author.types';

interface Conflict {
  /** The version this editor read and edited. */
  baseVersion: number;
  base: string | null;
  mine: string;
  theirsVersion: number;
  theirs: string;
  merge: MergeResult | null;
  message: string;
}

type StatusChange = 'Frozen' | 'Retired';

/**
 * The policy workspace (FR-P15): the source in the Studio document format (comments, trailing commas, `$` annotations)
 * beside a visual editor built from the engine's visual model. The TEXT is the truth: a visual edit goes to
 * `POST policies/visual` (nothing saved), comes back as one splice per edit, and is adopted only when the round trip is
 * proven (`proveRoundTrip`); the registry received is sent back so ids stay stable. Every change is validated by the
 * engine (`POST policies/validate`, debounced, the previous request cancelled) and its diagnostics jump to the line and
 * column. Saving writes a new revision — never the live account — and a stale editor gets `-409`: the conflict panel
 * keeps both texts, offers a three-way merge, and nothing is re-sent without a click. Revisions, diffs, freeze / retire /
 * fork, and "run a comparison from this saved version" complete the workspace. Writes need `portfolio.manage`; a
 * reader can try edits (validate / visual are reads) but has no save.
 */
@Component({
  selector: 'app-pi-policy-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkStateComponent,
    PiStateComponent,
    ReasonDialogComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
    DiffViewComponent,
    PiPolicyVisualComponent,
    PiPolicyDiagnosticsComponent,
    PiPolicyRevisionsComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .ws {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
        gap: 12px;
        align-items: start;
      }
      .ws > * {
        min-width: 0;
      }
      .src {
        width: 100%;
        min-height: 28rem;
        font-family: var(--font-mono, monospace);
        font-size: 0.85rem;
        line-height: 1.4;
        tab-size: 2;
        resize: vertical;
        box-sizing: border-box;
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin: 6px 0;
      }
      .never-live {
        border-left: 4px solid var(--accent, #2563eb);
        padding: 6px 10px;
        margin: 6px 0 10px;
      }
      .conflict textarea {
        width: 100%;
        min-height: 8rem;
        font-family: var(--font-mono, monospace);
        font-size: 0.8rem;
        box-sizing: border-box;
      }
      .pane-head {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
      }
      .pane-head h3 {
        margin: 0;
      }
      .diag {
        margin-top: 8px;
      }
      .diag-h {
        margin: 0 0 4px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .help summary {
        cursor: pointer;
      }
      .notices {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 8px;
      }
      .blocker {
        margin: 0 0 6px;
      }
      .grid2 {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
        gap: 8px;
      }
    `,
  ],
  template: `
    @if (invalidId) {
      <div data-testid="pi-pol-invalid">
        <rk-state
          status="notFound"
          title="Hidden from you or does not exist"
          [message]="'“' + raw + '” is not a policy id.'"
        >
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/policies">All policies</a>
        </rk-state>
      </div>
    } @else {
      <rk-page-shell
        [title]="pageTitle()"
        titleTestId="pi-pol-title"
        [eyebrow]="eyebrow()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="isNew ? undefined : readAt()"
        [source]="isNew ? null : 'engine policy record'"
        testId="pi-pol-meta"
      >
        <p rkLede class="never-live small" role="note" data-testid="pi-pol-never-live">
          <strong>{{ neverLive }}</strong>
        </p>
        <ng-container rkStatus>
          @if (policy(); as p) {
            <rk-chip [state]="statusState(p.status)" data-testid="pi-pol-status" />
            <span class="small muted"
              >v{{ baseVersion() }}{{ viewing() !== null ? ' (a past revision)' : '' }}</span
            >
          }
          @if (ready()) {
            <span
              class="pill"
              [class]="'pill tone-' + (dirty() ? 'warn' : 'ok')"
              role="status"
              data-testid="pi-pol-dirty"
            >
              {{ dirty() ? 'Unsaved changes' : isNew ? 'Not saved yet' : 'Saved' }}
            </span>
          }
        </ng-container>
        <ng-container rkActions>
          @if (ready() && canManage && viewing() === null) {
            @if (isNew || editable()) {
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="!canSave()"
                (click)="openSave()"
                data-testid="pi-pol-save"
              >
                {{ isNew ? 'Create policy' : 'Save revision' }}
              </button>
            }
            @if (!isNew && policy(); as p) {
              @if (p.status !== 'Retired') {
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="dirty()"
                  (click)="comparing.set(true)"
                  data-testid="pi-pol-compare"
                >
                  Run a comparison from v{{ baseVersion() }}
                </button>
              }
              @if (canFreezeNow()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="dirty()"
                  (click)="openStatus('Frozen')"
                  data-testid="pi-pol-freeze"
                >
                  Freeze
                </button>
              }
              @if (canRetireNow()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="dirty()"
                  (click)="openStatus('Retired')"
                  data-testid="pi-pol-retire"
                >
                  Retire
                </button>
              }
              @if (!editable()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="forking.set(true)"
                  data-testid="pi-pol-fork"
                >
                  Fork to a new draft
                </button>
              }
            }
          }
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/policies">All policies</a>
        </ng-container>
        <div rkNotice class="notices">
          @if (ready()) {
            @if (viewing() !== null) {
              <p class="notice notice--warn small" role="status" data-testid="pi-pol-viewing">
                Viewing v{{ viewing() }} read-only.
                <a [routerLink]="[]" [queryParams]="{ version: null }" queryParamsHandling="merge"
                  >Open the current version</a
                >
              </p>
            } @else if (policy() && !editable()) {
              <p class="notice notice--warn small" role="status" data-testid="pi-pol-immutable">
                A {{ policy()!.status }} policy is immutable.
                @if (canManage) {
                  Fork it to edit a new draft.
                }
              </p>
            }
            @if (!canManage) {
              <p class="notice small" role="status" data-testid="pi-pol-readonly-role">
                You can try edits and see the engine's diagnostics here (nothing is saved); saving,
                freezing and running a comparison need <code>portfolio.manage</code>.
              </p>
            }
            @if (remoteVersion(); as rv) {
              <p class="notice notice--warn small" role="alert" data-testid="pi-pol-remote">
                Someone saved v{{ rv }} since you opened v{{ baseVersion() }}. Your edit is kept;
                saving it will be refused as stale until you reconcile the two.
              </p>
            }
            @if (recovery(); as rec) {
              <div class="notice notice--warn small" role="status" data-testid="pi-pol-recovery">
                <span>
                  An unsaved edit of this policy is kept in this browser (edited from v{{
                    rec.baseVersion || 'new'
                  }}, {{ utc(rec.savedAtUtc) }}).
                </span>
                <span class="row">
                  <button
                    type="button"
                    class="btn btn-sm"
                    (click)="restoreDraft()"
                    data-testid="pi-pol-restore"
                  >
                    Restore it
                  </button>
                  <rk-confirm-action
                    label="Discard it"
                    title="Discard the edit kept in this browser?"
                    [summary]="
                      'The unsaved edit of this policy (from v' +
                      (rec.baseVersion || 'new') +
                      ', kept ' +
                      utc(rec.savedAtUtc) +
                      ') is deleted from this browser.'
                    "
                    [changes]="['The kept edit is deleted from this browser.']"
                    [unchanged]="[
                      'The saved policy and every revision.',
                      'The text in the editor now.',
                      'The live account.',
                    ]"
                    undo="Cannot be undone: restore it first if you may want it."
                    confirmLabel="Discard the kept edit"
                    variant="destructive"
                    testId="pi-pol-discard"
                    (confirmed)="discardDraft()"
                  />
                </span>
              </div>
            }
            @if (notice(); as n) {
              <div
                class="notice"
                [class]="'notice notice--' + n.tone"
                role="status"
                data-testid="pi-pol-notice"
              >
                <span>{{ n.text }}</span>
                @if (n.link) {
                  <a [routerLink]="n.link.route" data-testid="pi-pol-notice-link">{{
                    n.link.label
                  }}</a>
                }
              </div>
            }
          }
        </div>

        @if (!isNew) {
          <app-pi-state [state]="loadPanel()" shape="facts" (retry)="load()">
            <a routerLink="/portfolio-intelligence/policies">All policies</a>
          </app-pi-state>
        }

        @if (ready()) {
          @if (conflict(); as c) {
            <section
              class="panel conflict"
              aria-labelledby="pi-pol-conflict-h"
              data-testid="pi-pol-conflict"
            >
              <h3 id="pi-pol-conflict-h">
                Your save was refused: the policy changed (v{{ c.baseVersion }} → v{{
                  c.theirsVersion
                }})
              </h3>
              <p class="small">
                {{ c.message }} Nothing was overwritten. Your text is still in the editor and kept
                in this browser.
              </p>
              <div class="grid2">
                <div>
                  <label class="small" for="pi-pol-theirs"
                    >v{{ c.theirsVersion }} (saved by someone else)</label
                  >
                  <textarea
                    id="pi-pol-theirs"
                    readonly
                    [value]="c.theirs"
                    data-testid="pi-pol-conflict-theirs"
                  ></textarea>
                </div>
                <div>
                  <label class="small" for="pi-pol-mine">Your edit (of v{{ c.baseVersion }})</label>
                  <textarea
                    id="pi-pol-mine"
                    readonly
                    [value]="c.mine"
                    data-testid="pi-pol-conflict-mine"
                  ></textarea>
                </div>
              </div>
              <app-rs-diff-view
                [lines]="conflictLines()"
                label="v{{ c.theirsVersion }} → your edit"
                fromLabel="v{{ c.theirsVersion }}"
                toLabel="yours"
              />
              @if (c.merge; as m) {
                <p class="small" data-testid="pi-pol-merge">
                  {{
                    m.clean
                      ? 'The two edits combine cleanly (three-way line merge).'
                      : m.conflicts.length +
                        ' region(s) were changed on both sides: no automatic merge.'
                  }}
                </p>
              }
              <div class="row">
                @if (c.merge?.clean) {
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    (click)="useMerged()"
                    data-testid="pi-pol-use-merged"
                  >
                    Use the merged text (on v{{ c.theirsVersion }})
                  </button>
                }
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="keepMine()"
                  data-testid="pi-pol-keep-mine"
                >
                  Keep my text on v{{ c.theirsVersion }}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="takeTheirs()"
                  data-testid="pi-pol-take-theirs"
                >
                  Load v{{ c.theirsVersion }} (my text stays in this browser)
                </button>
              </div>
              <p class="small muted">
                Each choice only changes the editor: you review it and save again yourself.
              </p>
            </section>
          }

          @if (saveBlocker(); as b) {
            <p class="small muted blocker" data-testid="pi-pol-save-blocker">{{ b }}</p>
          }
          @if (!isNew && policyId) {
            <p class="small blocker">
              <a
                routerLink="/portfolio-intelligence/stress-runs"
                [queryParams]="{ accountId: policy()?.tradingAccountId ?? null }"
                >Stress lab</a
              >
              <span class="muted">
                — stress a comparison of this policy under seven scenarios.</span
              >
            </p>
          }
          @if (unsafe().length) {
            <div class="notice notice--bad small" role="alert" data-testid="pi-pol-unsafe">
              <span>
                <strong>The engine refuses an unsafe rule:</strong>
                @for (d of unsafe(); track $index) {
                  <code>{{ d.code }}</code> at <code>{{ d.path }}</code> — {{ unsafeText(d.code)
                  }}{{ $last ? '.' : ';' }}
                }
              </span>
            </div>
          }

          <div class="ws">
            <section class="panel" aria-labelledby="pi-pol-src-h">
              <div class="pane-head">
                <h3 id="pi-pol-src-h">Source</h3>
                <span class="row" role="toolbar" aria-label="Source edits">
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="!undoStack().length || !sourceEditable()"
                    (click)="undo()"
                    data-testid="pi-pol-undo"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="!redoStack().length || !sourceEditable()"
                    (click)="redo()"
                    data-testid="pi-pol-redo"
                  >
                    Redo
                  </button>
                </span>
              </div>
              <label class="sr-only" for="pi-pol-source">Policy source (JSON with comments)</label>
              <textarea
                #sourceArea
                id="pi-pol-source"
                class="src input"
                spellcheck="false"
                [readOnly]="!sourceEditable()"
                [value]="source()"
                (input)="onSource($any($event.target).value)"
                aria-describedby="pi-pol-source-help"
                data-testid="pi-pol-source"
              ></textarea>
              <div class="diag">
                <h4 id="pi-pol-diag-h" class="diag-h">
                  Diagnostics
                  <span class="small muted">— click one to jump to its line and column</span>
                </h4>
                <app-pi-policy-diagnostics
                  [diagnostics]="diagnostics()"
                  (jump)="jumpToDiagnostic($event)"
                />
              </div>
              <details class="small muted help">
                <summary>About the source format</summary>
                <p id="pi-pol-source-help" class="small muted">
                  Comments (<code>//</code>, <code>/* */</code>), trailing commas and
                  <code>$</code> annotations are allowed. The visual editor changes only the bytes
                  of the value it edits; annotations, unknown keys, duplicates and wrong-typed
                  values stay exactly as written (source-only).
                </p>
              </details>
              <p class="small" role="status" data-testid="pi-pol-validation">
                @if (validating()) {
                  Checking with the engine…
                } @else if (validateError()) {
                  <span class="bad">{{ validateError() }}</span>
                } @else if (validation(); as v) {
                  {{ v.valid ? 'Valid' : 'Not valid' }}
                  @if (v.hash) {
                    · hash <code>{{ v.hash.slice(0, 12) }}</code>
                  }
                  @if (v.estimate; as e) {
                    · {{ e.alternatives }} alternative(s), {{ e.replays }} of at most
                    {{ e.maxReplays }} replays, {{ e.members }} member(s), {{ e.windowDays }} day(s)
                  }
                }
              </p>
              @if (!isNew && validation()?.invalidationAgainstCurrent; as inv) {
                <p class="small" data-testid="pi-pol-would-invalidate">
                  Saving this over v{{ baseVersion() }} changes: {{ invalidationLabel(inv) }}.
                  {{
                    inv.invalidatesComparisons
                      ? 'Saved comparisons of earlier revisions become stale.'
                      : 'No saved comparison becomes stale.'
                  }}
                </p>
              }
            </section>

            <section class="panel" aria-labelledby="pi-pol-vis-h">
              <h3 id="pi-pol-vis-h">Visual editor</h3>
              <p class="small muted"
                >Built from the engine's model; each change is one checked text splice.</p
              >
              <app-pi-policy-visual
                [model]="model()"
                [disabled]="!sourceEditable()"
                [busy]="visualBusy()"
                [problem]="visualProblem()"
                (edit)="applyVisual($event)"
                (jumpLine)="jumpTo($event, 1)"
                (jumpSpan)="jumpToSpan($event)"
              />
            </section>
          </div>

          @if (!isNew && policyId) {
            <section class="panel" aria-labelledby="pi-pol-rev-h">
              <h3 id="pi-pol-rev-h">Revisions and diff</h3>
              <app-pi-policy-revisions
                #revisions
                [policyId]="policyId"
                [currentVersion]="currentVersion()"
                [viewing]="viewing()"
              />
            </section>
          }
        }
      </rk-page-shell>

      <app-rs-reason-dialog
        [focusCancel]="true"
        [open]="saving()"
        [title]="isNew ? 'Create this policy?' : 'Save revision v' + (baseVersion() + 1) + '?'"
        [message]="neverLive"
        [confirmLabel]="isNew ? 'Create policy' : 'Save revision'"
        reasonLabel="What changed and why"
        [problems]="saveProblems()"
        [busy]="saveBusy()"
        [error]="saveError()"
        (confirmed)="save($event)"
        (cancelled)="saving.set(false)"
      >
        <div data-testid="pi-pol-save-summary">
          @if (!isNew) {
            <p class="small">
              Saved against v{{ baseVersion() }}: if someone saved since, the engine refuses it and
              nothing is overwritten.
            </p>
          }
          @if (validation()?.invalidationAgainstCurrent; as inv) {
            <p class="small">Stages that change: {{ invalidationLabel(inv) }}.</p>
            <ul class="small">
              @for (r of inv.recompute; track r) {
                <li>{{ r }}</li>
              }
            </ul>
            <p class="small">
              {{
                inv.invalidatesComparisons
                  ? 'Saved comparisons of earlier revisions will be marked stale (with the stages named).'
                  : 'No saved comparison becomes stale.'
              }}
            </p>
          }
        </div>
      </app-rs-reason-dialog>

      <app-rs-reason-dialog
        [open]="statusChange() !== null"
        [title]="
          statusChange() === 'Frozen' ? 'Freeze v' + baseVersion() + '?' : 'Retire this policy?'
        "
        [message]="
          statusChange() === 'Frozen'
            ? 'A frozen policy is immutable: its revision may back comparisons and stress runs; edit a fork instead. ' +
              neverLive
            : 'A retired policy backs no new comparison; every revision is kept. ' + neverLive
        "
        [confirmLabel]="statusChange() === 'Frozen' ? 'Freeze' : 'Retire'"
        [tone]="statusChange() === 'Retired' ? 'danger' : 'primary'"
        [problems]="statusProblems()"
        [blocked]="statusBlocked()"
        [focusCancel]="true"
        [busy]="saveBusy()"
        [error]="saveError()"
        (confirmed)="changeStatus($event)"
        (cancelled)="statusChange.set(null)"
      >
        <app-typed-confirm [word]="statusWord()" [(typed)]="typed" />
      </app-rs-reason-dialog>

      <app-rs-reason-dialog
        [focusCancel]="true"
        [open]="forking()"
        title="Fork this policy into a new draft?"
        [message]="
          'A new Draft policy starts from v' + baseVersion() + ' of #' + policyId + '. ' + neverLive
        "
        confirmLabel="Fork"
        [busy]="saveBusy()"
        [error]="saveError()"
        (confirmed)="fork($event)"
        (cancelled)="forking.set(false)"
      />

      <app-confirm-dialog
        [open]="comparing()"
        title="Run a comparison from this saved version?"
        [message]="
          'Compares every alternative of policy #' +
          policyId +
          ' v' +
          baseVersion() +
          ' (its scope, window, objective, costs and ceiling) against the frozen incumbent. It charges a look at history to the trial family. Nothing is applied to the account.'
        "
        confirmLabel="Run comparison"
        [loading]="compareBusy()"
        (confirm)="runComparison()"
        (cancelled)="comparing.set(false)"
      />
    }
  `,
})
export class PiPolicyEditorPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly compareApi = inject(PiCompareApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly sourceArea = viewChild<ElementRef<HTMLTextAreaElement>>('sourceArea');
  readonly revisionsCmp = viewChild<PiPolicyRevisionsComponent>('revisions');

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly neverLive = SAVE_NEVER_LIVE;
  readonly utc = utc;
  readonly tone = statusTone;
  readonly statusState = policyStatusState;
  /** When this page last read the policy (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);

  pageTitle(): string {
    if (this.isNew) return 'New policy';
    const p = this.policy();
    return p ? p.name : `Policy #${this.policyId}`;
  }
  eyebrow(): string {
    if (this.isNew) return 'Portfolio Intelligence · Author · new policy';
    const p = this.policy();
    return p
      ? `Policy #${p.id} · ${p.status} · v${this.baseVersion()}`
      : `Policy #${this.policyId}`;
  }
  trail(): RkCrumb[] {
    const t: RkCrumb[] = [{ label: 'Policies', route: '/portfolio-intelligence/policies' }];
    const p = this.policy();
    const acct = p?.tradingAccountId ?? (this.isNew ? this.accountId : null);
    if (acct) t.push({ kind: 'Account', label: `#${acct}`, route: piAccountRoute(acct)! });
    else if (p?.portfolioBacktestRunId)
      t.push({
        kind: 'Portfolio backtest',
        label: `#${p.portfolioBacktestRunId}`,
        route: tradingRoute.portfolioBacktest(p.portfolioBacktestRunId)!,
      });
    t.push({ kind: 'Policy', label: this.isNew ? 'new' : `#${this.policyId}` });
    return t;
  }
  facts(): RkFact[] {
    const p = this.policy();
    if (!p) return [];
    const f: RkFact[] = [
      p.tradingAccountId
        ? {
            label: 'Scope',
            value: `Account #${p.tradingAccountId}`,
            route: piAccountRoute(p.tradingAccountId)!,
          }
        : p.portfolioBacktestRunId
          ? {
              label: 'Scope',
              value: `Portfolio backtest #${p.portfolioBacktestRunId}`,
              route: tradingRoute.portfolioBacktest(p.portfolioBacktestRunId)!,
            }
          : { label: 'Scope', value: null, empty: 'not scoped' },
      {
        label: 'Objective',
        value: p.objectiveVersion === null ? null : `v${p.objectiveVersion}`,
        route:
          p.tradingAccountId && p.objectiveVersion !== null
            ? piAccountRoute(p.tradingAccountId, 'objective')!
            : undefined,
        empty: 'not bound',
      },
      { label: 'Hash', value: shortSha(p.hash), mono: true, hint: p.hash },
      {
        label: 'Comparisons',
        value: `${p.savedComparisons} saved`,
        aside: p.staleComparisons ? `${p.staleComparisons} stale` : 'none stale',
        testId: 'pi-pol-comparisons',
      },
      {
        label: 'Created',
        value: utcStamp(p.createdAtUtc),
        aside: p.createdBy ? `by ${p.createdBy}` : undefined,
      },
      { label: 'Updated', value: utcStamp(p.updatedAtUtc) },
    ];
    if (p.forkOfPolicyId)
      f.push({
        label: 'Forked from',
        value: `#${p.forkOfPolicyId}${p.forkOfVersion ? ' v' + p.forkOfVersion : ''}`,
        route: piRoute.policy(p.forkOfPolicyId)!,
      });
    if (p.frozenAtUtc) f.push({ label: 'Frozen', value: utcStamp(p.frozenAtUtc) });
    if (p.retiredAtUtc) f.push({ label: 'Retired', value: utcStamp(p.retiredAtUtc) });
    return f;
  }
  readonly unsafeText = (c: string) => unsafeRule(c) ?? c;
  readonly invalidationLabel = invalidationText;

  raw = '';
  isNew = false;
  invalidId = false;
  policyId: number | null = null;
  private accountId: number | null = null;

  readonly loadState = signal<PanelState<PortfolioPolicyDto>>(LOADING);
  readonly policy = signal<PortfolioPolicyDto | null>(null);
  readonly viewing = signal<number | null>(null);
  /** The current version of the policy (also while viewing a past one). */
  readonly currentVersion = signal(0);
  /** The version this editor read (`expectedVersion` of the next save); 0 for a new policy. */
  readonly baseVersion = signal(0);
  readonly baseSource = signal('');
  readonly source = signal('');
  readonly registry = signal<PolicyIdRegistry | null>(null);
  readonly model = signal<PolicyVisualModel | null>(null);

  readonly validation = signal<PolicyValidationDto | null>(null);
  private readonly validatedSource = signal<string | null>(null);
  readonly validating = signal(false);
  readonly validateError = signal<string | null>(null);
  readonly saveDiagnostics = signal<PolicyDiagnostic[] | null>(null);

  readonly visualBusy = signal(false);
  readonly visualProblem = signal<string | null>(null);
  readonly undoStack = signal<string[]>([]);
  readonly redoStack = signal<string[]>([]);
  private lastSnapshot = '';

  readonly saving = signal(false);
  readonly saveBusy = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly statusChange = signal<StatusChange | null>(null);
  readonly forking = signal(false);
  readonly comparing = signal(false);
  readonly compareBusy = signal(false);
  readonly typed = signal('');
  readonly notice = signal<{
    tone: 'ok' | 'warn' | 'bad';
    text: string;
    link?: { label: string; route: unknown[] };
  } | null>(null);
  readonly conflict = signal<Conflict | null>(null);
  readonly remoteVersion = signal<number | null>(null);
  readonly recovery = signal<PolicyDraftRecovery | null>(null);

  private readonly typed$ = new Subject<string>();
  private readonly now$ = new Subject<string>();

  readonly ready = computed(() => this.isNew || this.loadState().status === 'ready');
  readonly loadPanel = computed(() =>
    this.loadState().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.loadState(),
  );
  readonly dirty = computed(() => this.source() !== this.baseSource());
  readonly editable = computed(() => this.isNew || isEditable(this.policy()?.status));
  readonly sourceEditable = computed(() => this.viewing() === null && this.editable());
  readonly diagnostics = computed(
    () =>
      this.saveDiagnostics() ?? this.validation()?.diagnostics ?? this.model()?.diagnostics ?? [],
  );
  readonly unsafe = computed(() => unsafeDiagnostics(this.diagnostics()));
  readonly validationCurrent = computed(
    () => this.validatedSource() === this.source() && !this.validating(),
  );
  readonly saveBlocker = computed(() => {
    if (!this.canManage || this.viewing() !== null || !this.editable()) return null;
    if (!this.isNew && !this.dirty()) return 'Nothing to save.';
    if (!this.validationCurrent()) return 'Waiting for the engine to check the source…';
    if (errorCount(this.validation()?.diagnostics) > 0)
      return 'Fix the errors the engine found before saving.';
    if (this.conflict()) return 'Resolve the conflict first.';
    return null;
  });
  readonly canSave = computed(() => this.saveBlocker() === null && (this.isNew || this.dirty()));
  readonly saveProblems = computed(() => (this.saveBlocker() ? [this.saveBlocker()!] : []));
  readonly conflictLines = computed(() => {
    const c = this.conflict();
    return c ? diffLines(c.theirs, c.mine) : [];
  });
  readonly canFreezeNow = computed(() => canFreeze(this.policy()?.status));
  readonly canRetireNow = computed(() => canRetire(this.policy()?.status));
  readonly statusWord = computed(() =>
    this.statusChange() === 'Retired' ? RETIRE_WORD : FREEZE_WORD,
  );
  readonly statusProblems = computed(() => typedWordProblems(this.typed(), this.statusWord()));
  readonly statusBlocked = computed(() => typedBlocked(this.typed(), this.statusWord()));

  constructor() {
    merge(this.typed$.pipe(debounceTime(350)), this.now$)
      .pipe(
        switchMap((text) => {
          this.validating.set(true);
          return this.api
            .validate({
              source: text,
              registry: this.registry(),
              againstPolicyId: this.isNew ? null : this.policyId,
            })
            .pipe(
              map((r) => ({ text, r, e: null as unknown })),
              catchError((e: unknown) => of({ text, r: null, e })),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ text, r, e }) => {
        this.validating.set(false);
        if (text !== this.source()) return; // a newer text is on its way
        if (e || !r) {
          this.validateError.set(writeFailure(e, 'Could not check the source.').message);
          return;
        }
        if (!r.status || !r.data) {
          this.validateError.set(r.message || 'The engine refused to check the source.');
          return;
        }
        this.validateError.set(null);
        this.saveDiagnostics.set(null);
        this.validation.set(r.data);
        this.validatedSource.set(text);
        this.model.set(r.data.visual);
        this.registry.set(r.data.visual.registry);
      });
  }

  ngOnInit(): void {
    this.isNew = this.route.snapshot.data['isNew'] === true;
    this.accountId = positiveId(this.route.snapshot.queryParamMap.get('accountId'));
    if (this.isNew) {
      const draft = readDraft(appStorage, 'new');
      const start = newPolicySource(this.accountId);
      this.baseSource.set('');
      this.setSource(start, false);
      this.lastSnapshot = start;
      if (draft && draft.source !== start) this.recovery.set(draft);
      this.validateNow();
      return;
    }
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.policyId = positiveId(this.raw);
    if (this.policyId === null) {
      this.invalidId = true;
      return;
    }
    this.viewing.set(positiveId(this.route.snapshot.queryParamMap.get('version')));
    this.load();
    // `?version=` changes reuse this instance: open that revision (an unsaved edit stays in local recovery).
    const qsub = this.route.queryParamMap.subscribe((q) => {
      const v = positiveId(q.get('version'));
      if (v === this.viewing()) return;
      this.viewing.set(v);
      this.conflict.set(null);
      this.notice.set(null);
      this.load();
    });
    this.destroyRef.onDestroy(() => qsub.unsubscribe());
    if (this.activity) {
      const sub = this.activity.changes('policies').subscribe((t) => {
        if (t.event && t.event.subjectType === 'policy' && t.event.subjectId !== this.policyId)
          return;
        this.refreshQuietly();
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(): void {
    if (this.policyId === null) return;
    this.loadState.set(LOADING);
    const id = this.policyId;
    const viewing = this.viewing();
    forkJoin({
      p: this.api.policy(id, viewing),
      current: viewing !== null ? this.api.policy(id) : of(null),
    }).subscribe({
      next: ({ p, current }) => {
        this.readAt.set(new Date().toISOString());
        const s = envelopeState(p, 'The engine refused the policy.');
        this.loadState.set(s);
        if (s.status !== 'ready' || !s.data) return;
        const dto = s.data;
        const cur = current?.status && current.data ? current.data : dto;
        this.policy.set({ ...cur, version: cur.version });
        this.currentVersion.set(cur.version);
        this.adopt(dto, dto.version);
        if (viewing === null) {
          const draft = readDraft(appStorage, id);
          if (draft && draft.source !== (dto.sourceText ?? '')) this.recovery.set(draft);
        }
      },
      error: (e) => this.loadState.set(failureState(e, 'Could not load the policy.')),
    });
  }

  /** Takes a server text as the editor's base (after a load, a save or a chosen conflict side). */
  private adopt(dto: PortfolioPolicyDto, version: number): void {
    const text = dto.sourceText ?? '';
    this.baseVersion.set(version);
    this.baseSource.set(text);
    this.source.set(text);
    this.lastSnapshot = text;
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.remoteVersion.set(null);
    if (dto.visual) {
      this.model.set(dto.visual);
      this.registry.set(dto.visual.registry);
    }
    this.validateNow();
  }

  /** On a push / poll: re-read revisions; adopt a newer version only when nothing is unsaved here. */
  private refreshQuietly(): void {
    if (this.policyId === null) return;
    this.revisionsCmp()?.reload();
    this.api.policy(this.policyId).subscribe({
      next: (r) => {
        if (!r?.status || !r.data) return;
        const dto = r.data;
        this.currentVersion.set(dto.version);
        if (this.viewing() !== null) {
          this.policy.set(dto);
          return;
        }
        if (dto.version === this.baseVersion()) {
          this.policy.set(dto);
          return;
        }
        if (!this.dirty()) {
          this.policy.set(dto);
          this.adopt(dto, dto.version);
          this.notice.set({
            tone: 'warn',
            text: `v${dto.version} was saved elsewhere and is now loaded.`,
          });
        } else {
          this.remoteVersion.set(dto.version);
        }
      },
      error: () => undefined,
    });
  }

  // ── source ──

  onSource(text: string): void {
    if (!this.sourceEditable()) return;
    this.setSource(text, true);
  }

  private setSource(text: string, fromTyping: boolean): void {
    if (fromTyping && this.lastSnapshot !== text && this.undoStack().at(-1) !== this.lastSnapshot) {
      this.undoStack.set([...this.undoStack(), this.lastSnapshot].slice(-200));
      this.redoStack.set([]);
    }
    this.source.set(text);
    this.lastSnapshot = text;
    this.visualProblem.set(null);
    this.persistDraft();
    if (fromTyping) this.typed$.next(text);
  }

  private validateNow(): void {
    this.now$.next(this.source());
  }

  private persistDraft(): void {
    if (this.viewing() !== null) return;
    const key = this.isNew ? 'new' : this.policyId;
    if (key === null) return;
    if (
      this.source() === this.baseSource() ||
      (this.isNew && this.source() === newPolicySource(this.accountId))
    ) {
      clearDraft(appStorage, key);
      return;
    }
    saveDraft(appStorage, key, {
      baseVersion: this.baseVersion(),
      source: this.source(),
      savedAtUtc: new Date().toISOString(),
    });
  }

  restoreDraft(): void {
    const d = this.recovery();
    if (!d) return;
    this.recovery.set(null);
    this.undoStack.set([...this.undoStack(), this.source()]);
    // Saved against the version it was edited from: a newer version on the engine is a -409, never an overwrite.
    if (!this.isNew) this.baseVersion.set(d.baseVersion || this.baseVersion());
    this.source.set(d.source);
    this.lastSnapshot = d.source;
    this.validateNow();
  }

  discardDraft(): void {
    clearDraft(appStorage, this.isNew ? 'new' : (this.policyId ?? 'new'));
    this.recovery.set(null);
  }

  undo(): void {
    const stack = this.undoStack();
    if (!stack.length) return;
    const prev = stack[stack.length - 1];
    this.undoStack.set(stack.slice(0, -1));
    this.redoStack.set([...this.redoStack(), this.source()]);
    this.source.set(prev);
    this.lastSnapshot = prev;
    this.persistDraft();
    this.validateNow();
  }

  redo(): void {
    const stack = this.redoStack();
    if (!stack.length) return;
    const next = stack[stack.length - 1];
    this.redoStack.set(stack.slice(0, -1));
    this.undoStack.set([...this.undoStack(), this.source()]);
    this.source.set(next);
    this.lastSnapshot = next;
    this.persistDraft();
    this.validateNow();
  }

  // ── visual → source ──

  applyVisual(edit: PolicyVisualEdit): void {
    if (!this.sourceEditable() || this.visualBusy()) return;
    const sent = this.source();
    this.visualBusy.set(true);
    this.visualProblem.set(null);
    this.api.visual({ source: sent, edits: [edit], registry: this.registry() }).subscribe({
      next: (r) => {
        this.visualBusy.set(false);
        if (this.source() !== sent) {
          this.visualProblem.set(
            'The source changed while the edit was applied: nothing was adopted. Try the edit again.',
          );
          return;
        }
        if (!r?.status || !r.data) {
          const problems = r?.data?.problems ?? [];
          this.visualProblem.set(
            problems.length ? problems.join('; ') : r?.message || 'The engine refused the edit.',
          );
          return;
        }
        const proof = proveRoundTrip(sent, r.data);
        if (!proof.ok) {
          this.visualProblem.set(`Not adopted: ${proof.problem}.`);
          return;
        }
        this.undoStack.set([...this.undoStack(), sent].slice(-200));
        this.redoStack.set([]);
        this.source.set(proof.text);
        this.lastSnapshot = proof.text;
        this.model.set(r.data.model);
        this.registry.set(r.data.model.registry);
        this.persistDraft();
        this.validateNow();
      },
      error: (e) => {
        this.visualBusy.set(false);
        this.visualProblem.set(writeFailure(e, 'The engine refused the edit.').message);
      },
    });
  }

  // ── jumps ──

  jumpTo(line: number, column: number, length = 0): void {
    const ta = this.sourceArea()?.nativeElement;
    if (!ta) return;
    const start = offsetOf(this.source(), line, column);
    this.select(ta, start, start + length, line);
  }

  jumpToDiagnostic(d: PolicyDiagnostic): void {
    if (d.line) this.jumpTo(d.line, d.column ?? 1);
  }

  jumpToSpan(s: PolicySourceOnlyNode): void {
    const ta = this.sourceArea()?.nativeElement;
    if (!ta) return;
    this.select(ta, s.offset, s.offset + s.length, s.line);
  }

  private select(ta: HTMLTextAreaElement, start: number, end: number, line: number): void {
    ta.focus();
    ta.setSelectionRange(start, Math.max(start, end));
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 18;
    ta.scrollTop = Math.max(0, (line - 3) * lh);
  }

  // ── saving ──

  openSave(): void {
    if (!this.canSave()) return;
    this.saveError.set(null);
    this.saving.set(true);
  }

  save(reason: string): void {
    if (!this.canSave()) return;
    const text = this.source();
    this.saveBusy.set(true);
    this.saveError.set(null);
    const call = this.isNew
      ? this.api.create({ source: text, reason })
      : this.api.update(this.policyId!, {
          source: text,
          reason,
          expectedVersion: this.baseVersion(),
        });
    call.subscribe({
      next: (r) => {
        this.saveBusy.set(false);
        this.afterSave(saveOutcome(r), text);
      },
      error: (e) => {
        this.saveBusy.set(false);
        if (isHttpConflict(e)) {
          this.afterSave({ kind: 'conflict', message: writeFailure(e).message }, text);
          return;
        }
        this.saveError.set(writeFailure(e, 'The engine refused the save.').message);
      },
    });
  }

  private afterSave(o: ReturnType<typeof saveOutcome>, text: string): void {
    switch (o.kind) {
      case 'saved': {
        this.saving.set(false);
        const res = o.result;
        if (this.isNew) {
          clearDraft(appStorage, 'new');
          void this.router.navigate(['/portfolio-intelligence/policies', res.policyId], {
            replaceUrl: true,
          });
          return;
        }
        clearDraft(appStorage, this.policyId!);
        this.baseVersion.set(res.version);
        this.currentVersion.set(res.version);
        this.baseSource.set(text);
        this.remoteVersion.set(null);
        this.notice.set({ tone: 'ok', text: this.savedText(o.message, res) });
        this.reloadMeta();
        this.validateNow();
        return;
      }
      case 'conflict':
        this.saving.set(false);
        this.openConflict(o.message, text);
        return;
      case 'approval':
        this.saving.set(false);
        this.notice.set({ tone: 'warn', text: o.message });
        return;
      case 'invalid':
        this.saveDiagnostics.set(o.diagnostics);
        this.saveError.set(o.message);
        return;
      default:
        this.saveError.set(o.message);
    }
  }

  private savedText(message: string, r: PolicySaveResult): string {
    const stages =
      r.invalidation?.changedStages.map((s) => STAGE_LABEL[s] ?? s).join(', ') || 'no stage';
    const stale = r.invalidatedComparisons.length
      ? ` ${r.invalidatedComparisons.length} saved comparison(s) now stale: ${r.invalidatedComparisons.map((c) => '#' + c.comparisonId).join(', ')}.`
      : ' No saved comparison became stale.';
    return `${message} v${r.version} (${r.status}); changed: ${stages}.${stale} The live account is unchanged.`;
  }

  private reloadMeta(): void {
    if (this.policyId === null) return;
    this.api.policy(this.policyId).subscribe({
      next: (r) => {
        if (r?.status && r.data) {
          this.policy.set(r.data);
          this.currentVersion.set(r.data.version);
        }
      },
      error: () => undefined,
    });
    this.revisionsCmp()?.reload();
  }

  /** A stale save: read the current version (and the base the edit started from), keep both, offer a merge. */
  private openConflict(message: string, mine: string): void {
    if (this.policyId === null) return;
    const baseVersion = this.baseVersion();
    saveDraft(appStorage, this.policyId, {
      baseVersion,
      source: mine,
      savedAtUtc: new Date().toISOString(),
    });
    forkJoin({
      cur: this.api.policy(this.policyId),
      base:
        baseVersion > 0
          ? this.api.policy(this.policyId, baseVersion).pipe(catchError(() => of(null)))
          : of(null),
    }).subscribe({
      next: ({ cur, base }) => {
        if (!cur?.status || !cur.data) {
          this.notice.set({
            tone: 'bad',
            text: `${message} The current version could not be read: ${cur?.message ?? ''}`,
          });
          return;
        }
        const theirs = cur.data.sourceText ?? '';
        const baseText = base?.status && base.data ? (base.data.sourceText ?? '') : null;
        this.policy.set(cur.data);
        this.currentVersion.set(cur.data.version);
        this.conflict.set({
          baseVersion,
          base: baseText,
          mine,
          theirsVersion: cur.data.version,
          theirs,
          merge: baseText !== null ? mergeThreeWay(baseText, mine, theirs) : null,
          message,
        });
      },
      error: (e) => this.notice.set({ tone: 'bad', text: `${message} ${writeFailure(e).message}` }),
    });
  }

  useMerged(): void {
    const c = this.conflict();
    if (!c?.merge?.clean) return;
    this.resolveOn(c, c.merge.text);
  }

  keepMine(): void {
    const c = this.conflict();
    if (c) this.resolveOn(c, c.mine);
  }

  takeTheirs(): void {
    const c = this.conflict();
    if (c) this.resolveOn(c, c.theirs);
  }

  /** The editor now edits v{theirs}; the chosen text is unsaved until the person saves it. */
  private resolveOn(c: Conflict, text: string): void {
    this.undoStack.set([...this.undoStack(), this.source()]);
    this.baseVersion.set(c.theirsVersion);
    this.baseSource.set(c.theirs);
    this.source.set(text);
    this.lastSnapshot = text;
    this.conflict.set(null);
    this.remoteVersion.set(null);
    this.persistDraft();
    this.revisionsCmp()?.reload();
    this.validateNow();
  }

  // ── status, fork, comparison ──

  openStatus(s: StatusChange): void {
    this.typed.set('');
    this.saveError.set(null);
    this.statusChange.set(s);
  }

  changeStatus(reason: string): void {
    const status = this.statusChange();
    if (!status || this.policyId === null || this.statusProblems().length || this.statusBlocked())
      return;
    this.saveBusy.set(true);
    this.saveError.set(null);
    this.api
      .update(this.policyId, { status, reason, expectedVersion: this.baseVersion() })
      .subscribe({
        next: (r) => {
          this.saveBusy.set(false);
          const o = saveOutcome(r);
          if (o.kind === 'saved') {
            this.statusChange.set(null);
            this.notice.set({
              tone: 'ok',
              text: `${o.message} The policy is ${o.result.status}. The live account is unchanged.`,
            });
            this.reloadMeta();
          } else if (o.kind === 'conflict') {
            this.statusChange.set(null);
            this.notice.set({
              tone: 'warn',
              text: `${o.message} The current version was reloaded; nothing changed.`,
            });
            this.load();
          } else if (o.kind === 'approval') {
            this.statusChange.set(null);
            this.notice.set({ tone: 'warn', text: o.message });
          } else {
            this.saveError.set(o.message);
          }
        },
        error: (e) => {
          this.saveBusy.set(false);
          this.saveError.set(writeFailure(e, 'The engine refused the change.').message);
        },
      });
  }

  fork(reason: string): void {
    if (this.policyId === null) return;
    this.saveBusy.set(true);
    this.saveError.set(null);
    this.api
      .create({
        source: this.baseSource(),
        reason,
        forkOfPolicyId: this.policyId,
        forkOfVersion: this.baseVersion(),
      })
      .subscribe({
        next: (r) => {
          this.saveBusy.set(false);
          const o = saveOutcome(r);
          if (o.kind === 'saved') {
            this.forking.set(false);
            void this.router.navigate(['/portfolio-intelligence/policies', o.result.policyId]);
          } else if (o.kind === 'approval') {
            this.forking.set(false);
            this.notice.set({ tone: 'warn', text: o.message });
          } else this.saveError.set(o.message);
        },
        error: (e) => {
          this.saveBusy.set(false);
          this.saveError.set(writeFailure(e, 'The engine refused the fork.').message);
        },
      });
  }

  private compareKey: string | null = null;

  runComparison(): void {
    const p = this.policy();
    if (!p || this.policyId === null || this.dirty()) return;
    this.compareBusy.set(true);
    // One key per confirmed request: a retry after a lost answer is the SAME comparison, never a second one.
    this.compareKey ??= idempotencyKey(`console:policy:${this.policyId}:v${this.baseVersion()}`);
    this.compareApi
      .queue({
        kind: 'ExplicitAlternatives',
        subjectStrategyIds: [],
        policyId: this.policyId,
        policyVersion: this.baseVersion(),
        idempotencyKey: this.compareKey,
      })
      .subscribe({
        next: (r) => {
          this.compareBusy.set(false);
          this.comparing.set(false);
          if (r?.status && typeof r.data === 'number') {
            this.compareKey = null;
            this.notice.set({
              tone: 'ok',
              text: `${r.message || 'Comparison queued.'} From policy #${this.policyId} v${this.baseVersion()}.`,
              link: {
                label: `Open comparison #${r.data}`,
                route: ['/portfolio-intelligence/comparisons', r.data],
              },
            });
          } else if (r?.responseCode === '-202-approval') {
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          } else {
            this.compareKey = null;
            this.notice.set({
              tone: 'bad',
              text: r?.message || 'The engine refused the comparison.',
            });
          }
        },
        error: (e) => {
          this.compareBusy.set(false);
          this.comparing.set(false);
          this.notice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the comparison.').message,
          });
        },
      });
  }
}
