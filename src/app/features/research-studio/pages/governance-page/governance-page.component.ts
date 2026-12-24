import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  RkStateComponent,
  type RkCrumb,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { GOVERNANCE_STYLES } from '../../components/governance-styles';
import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../components/reason-dialog/reason-dialog.component';
import { QuarantineReviewComponent } from '../../components/quarantine-review/quarantine-review.component';
import { ResearchStudioApiService } from '../../research-studio-api.service';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import {
  CONSENT_WITHDRAWAL_WORD,
  DATASET_TIMEFRAMES,
  EXPORT_FLAGS,
  FEATURE_FLAGS,
  POLICY_FLAGS,
  flagsOn,
  govUtc,
  policyChangeSummary,
  policyVersionText,
  ruleRemoval,
  STUDY_PAGE_SIZES,
  pageWindow,
  pageWindowText,
  studiesRequest,
  datasetRuleConsequence,
  datasetRuleProblems,
  policyChange,
  policyRequest,
  ruleSpecificity,
  quarantineBadge,
  visibilityText,
  type PolicyFlag,
} from '../../model/governance';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import type { ResearchStudySummary } from '../../research-studio.types';
import type {
  QuarantineSummary,
  ResearchDataPolicy,
  ResearchDatasetRight,
  ResearchQuarantine,
  SetDatasetRightRequest,
  StudyOwnerCandidate,
} from '../../types/governance.types';
import {
  OwnerPickerComponent,
  ownerCandidateName,
} from '../../components/owner-picker/owner-picker.component';
import { personText } from '../../model/studio-format';

type PolicyDraft = Record<PolicyFlag, boolean>;

/**
 * Research governance (W8, `/research-studio/governance`): the organisation's research data-use policy (consent and
 * what may leave), its per-dataset rules (symbol × timeframe, `*` wildcards, the most specific wins), the quarantine
 * review queue and the research manager's view of every study. Reading needs studio.read; every change studio.manage
 * (Admin/Owner, never delegated). Narrowing applies at once: withdrawing consent quarantines ALL research, opting a
 * dataset out quarantines the studies that read it.
 *
 * Research kit layout (console redesign 2026-12-22, docs/design/research-ui-kit.md): `rk-page-shell` with the role
 * chip and one Refresh; a KPI strip read from the policy (one as-of = when it was read); the quarantine review queue
 * FIRST (the actionable list), then the policy as switch rows (Save / Discard only once something changed), the
 * dataset rules (form in a split view), and every study (managers; others see why not). Withdrawing consent takes the
 * typed word WITHDRAW, confirming a quarantine the word CONFIRM (in `app-rs-quarantine-review`).
 */
@Component({
  selector: 'app-governance-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    QuarantineReviewComponent,
    OwnerPickerComponent,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkChipComponent,
    RkStateComponent,
    RkSplitViewComponent,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Research Studio · Governance"
      title="Research governance"
      lede="What the organisation's own research may use and export, the per-dataset rules, and what is quarantined because of them. The platform's pooled-learning consent is separate."
      [trail]="trail"
      [kpis]="kpis()"
      kpiLabel="Governance at a glance"
      [asOf]="kpis().length ? readAt() : undefined"
      [source]="kpis().length ? kpiSource() : null"
      [rail]="true"
      railLabel="Related records and what this means"
      testId="rs-gov-shell"
    >
      <span rkStatus data-testid="rs-gov-role-chip">
        <rk-chip
          [tone]="isManager() ? 'accent' : 'neutral'"
          [label]="isManager() ? 'Research manager' : 'Read only'"
          [hint]="
            isManager()
              ? 'You hold studio.manage: you can change the policy and rules, review quarantines and name owners.'
              : 'Changes need studio.manage (research manager).'
          "
        />
      </span>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="refreshing()" (refresh)="refreshAll()" />
      </ng-container>

      <p rkNotice class="note" role="status" data-testid="rs-gov-role">
        @if (isManager()) {
          You are a research manager (<code>studio.manage</code>): you can change the policy and
          dataset rules, review quarantines and name study owners.
        } @else {
          You can read the organisation's research governance. Changes need
          <code>studio.manage</code> (research manager — an Admin or Owner, never delegated).
        }
      </p>
      @if (policy().data; as d) {
        @if (!d.policy.allowResearchUse) {
          <p rkNotice class="note note--bad" role="alert" data-testid="rs-gov-consent-withdrawn">
            Research consent is withdrawn{{
              d.policy.consentWithdrawnAtUtc ? ' since ' + utc(d.policy.consentWithdrawnAtUtc) : ''
            }}{{ d.policy.updatedBy ? ' (by ' + d.policy.updatedBy + ')' : '' }}: all research is
            quarantined and notebooks are stopped.
          </p>
        }
        @if (d.openQuarantines > 0) {
          <p rkNotice class="note note--warn">
            {{ d.openQuarantines }} open
            {{ d.openQuarantines === 1 ? 'quarantine waits' : 'quarantines wait' }} for review.
            <button type="button" class="link" (click)="goToQueue()" data-testid="rs-gov-go-queue">
              Go to the review queue
            </button>
          </p>
        }
      }
      @if (refreshError(); as e) {
        <p rkNotice class="note note--warn" role="alert" data-testid="rs-gov-refresh-error">
          Could not refresh: {{ e }} The figures shown are from the last successful read.
        </p>
      }

      <!-- 1. Quarantine review: the actionable queue first -->
      <div id="rs-gov-queue" tabindex="-1" class="anchor">
        <rk-section
          title="Quarantine review"
          [count]="quarantines().data?.length ?? null"
          countNoun="quarantines"
          [tone]="openCount() > 0 ? 'warn' : null"
          [hint]="
            (isManager()
              ? 'Every quarantine of the organisation.'
              : 'Quarantines of the studies you can read.') +
            ' Clearing is refused while the cause still holds (consent still withdrawn, the dataset still opted out); withdrawn releases stay withdrawn.'
          "
          testId="rs-gov-quarantines"
        >
          <div rkToolbar class="seg" role="group" aria-label="Which quarantines">
            <button
              type="button"
              class="btn btn-sm"
              [class.on]="openOnly()"
              [attr.aria-pressed]="openOnly()"
              (click)="setOpenOnly(true)"
              data-testid="rs-gov-open-only"
            >
              Open
            </button>
            <button
              type="button"
              class="btn btn-sm"
              [class.on]="!openOnly()"
              [attr.aria-pressed]="!openOnly()"
              (click)="setOpenOnly(false)"
              data-testid="rs-gov-show-all"
            >
              All
            </button>
          </div>
          <app-rs-panel-state
            [state]="quarantines()"
            [emptyText]="openOnly() ? 'No open quarantines.' : 'Nothing was ever quarantined.'"
            (retry)="loadQuarantines()"
          />
          @if (quarantines().data?.length) {
            <app-rs-quarantine-review
              [rows]="quarantines().data!"
              [isManager]="isManager()"
              [caption]="openOnly() ? 'Open quarantines' : 'Every quarantine'"
              (reviewed)="loadQuarantines(true); loadPolicy(true)"
            />
          }
        </rk-section>
      </div>

      <!-- 2. Data-use policy -->
      <rk-section
        title="Research data-use policy"
        [hint]="policy().data ? versionText(policy().data!.policy) : null"
        testId="rs-gov-policy"
      >
        <app-rs-panel-state [state]="policy()" (retry)="loadPolicy()" />
        @if (policy().data; as d) {
          @if (d.policy.reason) {
            <p class="muted small">Last reason: “{{ d.policy.reason }}”</p>
          }
          <form (ngSubmit)="askPolicy()" aria-label="Data-use policy">
            <div class="switches">
              @for (f of flags; track f.key) {
                @let on = draft()?.[f.key] ?? false;
                <label
                  class="sw-row"
                  [class.sw-row--off]="!isManager()"
                  [class.sw-row--changed]="isChanged(f.key)"
                >
                  <input
                    type="checkbox"
                    class="sw"
                    [name]="f.key"
                    [disabled]="!isManager()"
                    [ngModel]="on"
                    (ngModelChange)="setFlag(f.key, $event)"
                    [attr.data-testid]="'rs-gov-flag-' + f.key"
                  />
                  <span class="sw-text">
                    <strong>{{ f.label }}</strong>
                    <span class="muted small">{{ f.help }}</span>
                  </span>
                  <span class="sw-state">
                    <rk-chip size="sm" [state]="flagChip(f.key, on)" />
                    @if (isChanged(f.key)) {
                      <span class="muted small">unsaved</span>
                    }
                  </span>
                </label>
              }
            </div>
            @if (isManager() && policyDirty()) {
              <div class="savebar" role="region" aria-label="Unsaved policy changes">
                <span class="small" data-testid="rs-gov-change-summary">{{ changeSummary() }}</span>
                <span class="savebar-acts">
                  <button type="button" class="btn btn-sm" (click)="resetDraft()">
                    Discard changes
                  </button>
                  <button
                    type="submit"
                    class="btn btn-sm"
                    [class.btn-primary]="!change().narrowed.length"
                    [class.btn-danger]="change().narrowed.length > 0"
                    [disabled]="busy()"
                    data-testid="rs-gov-policy-save"
                  >
                    Save policy…
                  </button>
                </span>
              </div>
            }
          </form>
          @if (policyMessage()) {
            <p class="ok" role="status">{{ policyMessage() }}</p>
          }
        }
      </rk-section>

      <!-- 3. Dataset rules -->
      <rk-section
        title="Dataset rules"
        [count]="policy().data ? policy().data!.datasetRights.length : null"
        countNoun="rules"
        hint="Symbol × timeframe (* = any). The most specific rule applies: symbol and timeframe › symbol › timeframe › *. No rule = research allowed."
        testId="rs-gov-rules"
      >
        @if (isManager()) {
          <button
            rkToolbar
            type="button"
            class="btn btn-sm"
            (click)="newRule()"
            data-testid="rs-gov-rule-new"
          >
            Add a rule…
          </button>
        }
        <rk-split-view
          [open]="!!ruleForm()"
          [title]="editingRule() ? 'Change rule #' + editingRule()!.id : 'New dataset rule'"
          eyebrow="Dataset rule"
          (closed)="closeRule()"
        >
          @if (policy().data; as d) {
            @if (!d.datasetRights.length) {
              <p class="muted" role="status" data-testid="rs-panel-empty">
                No dataset rules: every dataset may be used for research.
              </p>
            } @else {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Dataset rules table"
              >
                <table class="rk-table">
                  <caption class="sr-only">
                    Dataset rules, most specific first
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" class="num" title="1 = the most specific rule">Order</th>
                      <th scope="col">Symbol</th>
                      <th scope="col">Timeframe</th>
                      <th scope="col">Research</th>
                      <th scope="col">Licensed</th>
                      <th scope="col">Row-level export</th>
                      <th scope="col">Licence / note</th>
                      <th scope="col">Updated (UTC)</th>
                      <th scope="col"><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of sortedRules(); track r.id; let i = $index) {
                      <tr [attr.data-testid]="'rs-gov-rule-' + r.id">
                        <td class="num">{{ i + 1 }}</td>
                        <td class="mono">{{ r.symbol }}</td>
                        <td class="mono">{{ r.timeframe }}</td>
                        <td>
                          <rk-chip
                            size="sm"
                            [tone]="r.allowResearch ? 'ok' : 'bad'"
                            [label]="r.allowResearch ? 'Allowed' : 'Opted out'"
                          />
                        </td>
                        <td>{{ r.licensed ? 'Yes — inputs never leave' : 'No' }}</td>
                        <td>{{ r.allowRowLevelExport ? 'Allowed' : 'Forbidden' }}</td>
                        <td class="wrap">
                          {{ r.licenseRef ?? '' }}
                          @if (r.note) {
                            <div class="muted small">{{ r.note }}</div>
                          }
                          @if (!r.licenseRef && !r.note) {
                            <span class="muted">none</span>
                          }
                        </td>
                        <td class="nowrap">
                          {{ utc(r.updatedAtUtc) }}
                          <div class="muted small">by {{ r.updatedBy }} · v{{ r.version }}</div>
                        </td>
                        <td class="acts">
                          @if (isManager()) {
                            <button type="button" class="btn btn-sm" (click)="editRule(r)">
                              Edit…
                            </button>
                            <button
                              type="button"
                              class="btn btn-sm"
                              (click)="removing.set(r)"
                              [attr.data-testid]="'rs-gov-rule-remove-' + r.id"
                            >
                              Remove…
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          } @else if (policy().status !== 'loading') {
            <p class="muted small">The rules come with the data-use policy read above.</p>
          }

          <div rkDetail>
            @if (ruleForm(); as f) {
              <form
                class="rform"
                (ngSubmit)="saveRule()"
                aria-label="Dataset rule"
                data-testid="rs-gov-rule-form"
              >
                <div class="row">
                  <label class="col"
                    >Symbol (or *)<input
                      class="input"
                      name="sym"
                      maxlength="32"
                      [ngModel]="f.symbol"
                      (ngModelChange)="patchRule({ symbol: $event })"
                      [readOnly]="!!editingRule()"
                      data-testid="rs-gov-rule-symbol"
                  /></label>
                  <label class="col"
                    >Timeframe
                    <select
                      class="input"
                      name="tf"
                      [ngModel]="f.timeframe"
                      (ngModelChange)="patchRule({ timeframe: $event })"
                      [disabled]="!!editingRule()"
                      data-testid="rs-gov-rule-timeframe"
                    >
                      @for (t of timeframes; track t) {
                        <option [value]="t">{{ t === '*' ? '* (any)' : t }}</option>
                      }
                    </select>
                  </label>
                </div>
                <label class="col"
                  >Licence reference<input
                    class="input"
                    name="lic"
                    maxlength="200"
                    [ngModel]="f.licenseRef"
                    (ngModelChange)="patchRule({ licenseRef: $event })"
                /></label>
                <label class="check"
                  ><input
                    type="checkbox"
                    name="ar"
                    [ngModel]="f.allowResearch"
                    (ngModelChange)="patchRule({ allowResearch: $event })"
                    data-testid="rs-gov-rule-allow"
                  />
                  <span
                    >Allow research on this data (unticked = opted out: studies reading it are
                    quarantined)</span
                  ></label
                >
                <label class="check"
                  ><input
                    type="checkbox"
                    name="li"
                    [ngModel]="f.licensed"
                    (ngModelChange)="patchRule({ licensed: $event })"
                  />
                  <span>Licensed — input rows never leave the organisation</span></label
                >
                <label class="check"
                  ><input
                    type="checkbox"
                    name="rl"
                    [ngModel]="f.allowRowLevelExport"
                    (ngModelChange)="patchRule({ allowRowLevelExport: $event })"
                  />
                  <span>Allow row-level export (dated predictions)</span></label
                >
                <label class="col"
                  >Note<input
                    class="input"
                    name="note"
                    maxlength="1000"
                    [ngModel]="f.note"
                    (ngModelChange)="patchRule({ note: $event })"
                /></label>
                @if (ruleTouched()) {
                  @for (p of ruleProblems(); track p) {
                    <p class="err">{{ p }}</p>
                  }
                }
                @if (ruleError()) {
                  <p class="err" role="alert">{{ ruleError() }}</p>
                }
                <div class="row">
                  <button type="button" class="btn btn-sm" (click)="closeRule()">Cancel</button>
                  <button
                    type="submit"
                    class="btn btn-sm"
                    [class.btn-primary]="f.allowResearch"
                    [class.btn-danger]="!f.allowResearch"
                    [disabled]="busy() || ruleProblems().length > 0"
                    data-testid="rs-gov-rule-save"
                  >
                    {{ f.allowResearch ? 'Save rule' : 'Save rule (opts out)…' }}
                  </button>
                </div>
              </form>
            }
          </div>
        </rk-split-view>
      </rk-section>

      <!-- 4. Research manager: every study -->
      @if (isManager()) {
        <rk-section
          title="Every study (research manager)"
          [count]="studiesTotal()"
          countNoun="studies"
          hint="Every study of the organisation, private ones included, newest change first. Name an owner for a study whose owner left."
          testId="rs-gov-studies"
        >
          <app-refresh-button
            rkToolbar
            [refreshing]="studies().status === 'loading'"
            (refresh)="loadStudies()"
          />
          <form
            class="row"
            role="search"
            aria-label="Find studies"
            (submit)="$event.preventDefault(); searchStudies()"
          >
            <label class="col grow">
              <span>Name or description</span>
              <input
                class="input"
                type="search"
                maxlength="200"
                [ngModel]="studySearchInput()"
                (ngModelChange)="studySearchInput.set($event)"
                name="studySearch"
                data-testid="rs-gov-study-search"
              />
            </label>
            <label class="check">
              <input
                type="checkbox"
                [checked]="includeArchived()"
                (change)="setIncludeArchived($any($event.target).checked)"
                data-testid="rs-gov-study-archived"
              />
              Include archived
            </label>
            <button type="submit" class="btn btn-sm" data-testid="rs-gov-study-find">Find</button>
            @if (studySearch()) {
              <button type="button" class="btn btn-sm" (click)="clearStudySearch()">Clear</button>
            }
          </form>
          <app-rs-panel-state
            [state]="studies()"
            [emptyText]="studiesEmptyText()"
            (retry)="loadStudies()"
          />
          @if (studies().data?.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Studies of the organisation table"
            >
              <table class="rk-table">
                <caption class="sr-only">
                  Studies of the organisation
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Study</th>
                    <th scope="col">Market</th>
                    <th scope="col">Visibility</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Quarantine</th>
                    <th scope="col" class="num">Runs</th>
                    <th scope="col">Updated (UTC)</th>
                    <th scope="col"><span class="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of studies().data!; track s.id) {
                    <tr [attr.data-testid]="'rs-gov-study-' + s.id">
                      <td class="wrap">
                        <a [routerLink]="['/research-studio', s.id]">{{ s.name }}</a>
                        @if (s.isArchived) {
                          <rk-chip size="sm" tone="neutral" label="Archived" />
                        }
                      </td>
                      <td class="mono nowrap">{{ s.symbol ?? 'none' }} {{ s.timeframe ?? '' }}</td>
                      <td>
                        <span [title]="visText(s.visibility)">
                          <rk-chip size="sm" kind="fact" [label]="s.visibility ?? 'Organisation'" />
                        </span>
                      </td>
                      <td [attr.data-testid]="'rs-gov-owner-' + s.id">
                        {{ personText(s.ownerDisplayName, s.ownerAdminUserId, 'none') }}
                      </td>
                      <td>
                        @if (qBadge(s); as q) {
                          <span
                            class="qb"
                            [title]="q.title"
                            [attr.data-testid]="'rs-gov-study-quarantine-' + s.id"
                            ><rk-chip size="sm" [tone]="q.tone" [label]="q.text" /><span
                              class="sr-only"
                            >
                              — {{ q.title }}</span
                            ></span
                          >
                        } @else {
                          <span class="muted">clear</span>
                        }
                      </td>
                      <td class="num">{{ s.runCount }}</td>
                      <td class="nowrap">{{ utc(s.updatedAtUtc, false) }}</td>
                      <td class="acts">
                        <button
                          type="button"
                          class="btn btn-sm"
                          (click)="askClaim(s)"
                          [attr.data-testid]="'rs-gov-claim-' + s.id"
                        >
                          Name owner…
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (studies().status === 'ready' || studiesTotal() > 0) {
            @let w = studiesWindow();
            @let busyPage = studies().status === 'loading';
            <nav class="pager" aria-label="Pages of studies" data-testid="rs-gov-pager">
              <span class="small" role="status" aria-live="polite" data-testid="rs-gov-page-text">{{
                studiesWindowText()
              }}</span>
              <span class="pager-acts">
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="!w.hasPrev || busyPage"
                  (click)="goStudies(1)"
                  aria-label="First page"
                >
                  «
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="!w.hasPrev || busyPage"
                  (click)="goStudies(w.page - 1)"
                  aria-label="Previous page"
                  data-testid="rs-gov-page-prev"
                >
                  ‹ Prev
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="!w.hasNext || busyPage"
                  (click)="goStudies(w.page + 1)"
                  aria-label="Next page"
                  data-testid="rs-gov-page-next"
                >
                  Next ›
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="!w.hasNext || busyPage"
                  (click)="goStudies(w.pages)"
                  aria-label="Last page"
                >
                  »
                </button>
                <label class="inline">
                  <span>Per page</span>
                  <select
                    class="input"
                    [ngModel]="studyPageSize()"
                    (ngModelChange)="setStudyPageSize($event)"
                    name="studyPageSize"
                    data-testid="rs-gov-page-size"
                  >
                    @for (n of pageSizes; track n) {
                      <option [ngValue]="n">{{ n }}</option>
                    }
                  </select>
                </label>
              </span>
            </nav>
          }
          @if (claimMessage()) {
            <p class="ok" role="status">{{ claimMessage() }}</p>
          }
        </rk-section>
      } @else {
        <rk-section title="Every study (research manager)" testId="rs-gov-studies-locked">
          <rk-state
            status="noPermission"
            permission="studio.manage"
            why="only a research manager (an Admin or Owner) sees every study of the organisation, private ones included, and can name owners."
            [compact]="true"
          />
        </rk-section>
      }

      <!-- Rail -->
      <rk-section rkRail title="Related records" [level]="3" testId="rs-gov-related">
        <ul class="links">
          <li><a routerLink="/research-studio">Research Studio — studies</a></li>
          @if (canSee('/research-studio/bindings')) {
            <li><a routerLink="/research-studio/bindings">Model bindings</a></li>
          }
          @if (canOpenOps()) {
            <li>
              <a routerLink="/research-studio/ops" data-testid="rs-gov-link-ops"
                >Studio operations</a
              >
              <span class="muted small"> — where dataset snapshots are quarantined</span>
            </li>
          }
        </ul>
      </rk-section>
      @if (hints().length) {
        <rk-section rkRail title="What this means" [level]="3" testId="rs-gov-hints">
          <ul class="hints">
            @for (h of hints(); track h) {
              <li>{{ h }}</li>
            }
          </ul>
        </rk-section>
      }
      @if (policy().data; as d) {
        <rk-section rkRail title="Provenance" [level]="3">
          <div class="prov">
            <rk-chip
              kind="fact"
              key="policy"
              [label]="d.policy.version === 0 ? 'never set' : 'v' + d.policy.version"
            />
            @if (d.policy.updatedBy) {
              <rk-chip kind="fact" key="by" [label]="d.policy.updatedBy" />
            }
            @if (d.policy.updatedAtUtc) {
              <rk-chip kind="fact" key="updated" [label]="utc(d.policy.updatedAtUtc)" />
            }
            <rk-chip kind="fact" key="read" [label]="utc(readAt())" />
          </div>
        </rk-section>
      }
    </rk-page-shell>

    <!-- Dialogs -->
    <app-rs-reason-dialog
      [open]="policyConfirm()"
      [title]="
        change().withdrawsConsent
          ? 'Withdraw research consent?'
          : change().narrowed.length
            ? 'Narrow the research data-use policy?'
            : 'Change the research data-use policy?'
      "
      [message]="policyMessageText()"
      confirmLabel="Save policy"
      [tone]="change().narrowed.length ? 'danger' : 'primary'"
      [word]="change().withdrawsConsent ? withdrawWord : null"
      [initialFocus]="change().narrowed.length ? 'cancel' : 'reason'"
      [busy]="busy()"
      [error]="policyError()"
      (confirmed)="savePolicy($event)"
      (cancelled)="policyConfirm.set(false)"
    >
      <dl class="cons">
        <dt>What changes</dt>
        <dd>{{ changeSummary() }}.</dd>
        <dt>What does not change</dt>
        <dd>The platform's pooled-learning consent, and the dataset rules.</dd>
        <dt>Undo</dt>
        <dd>
          Save the policy again to widen it.{{
            change().withdrawsConsent
              ? ' Studies quarantined meanwhile stay quarantined until a research manager clears them.'
              : ''
          }}
        </dd>
      </dl>
    </app-rs-reason-dialog>

    <app-confirm-dialog
      [open]="!!ruleConfirm()"
      title="Opt this data out of research?"
      [message]="ruleConfirm() ?? ''"
      confirmLabel="Save rule"
      confirmVariant="destructive"
      [loading]="busy()"
      (confirm)="saveRule(true)"
      (cancelled)="ruleConfirm.set(null)"
    />

    <app-confirm-dialog
      [open]="!!removing()"
      [title]="
        'Remove the rule for ' +
        (removing()?.symbol ?? '') +
        ' ' +
        (removing()?.timeframe ?? '') +
        '?'
      "
      [message]="removal()?.text ?? ''"
      confirmLabel="Remove rule"
      [confirmVariant]="removal()?.narrows ? 'destructive' : 'primary'"
      [loading]="busy()"
      (confirm)="removeRule()"
      (cancelled)="removing.set(null)"
    />

    <app-rs-reason-dialog
      [open]="!!claiming()"
      [title]="'Name the owner of ' + (claiming()?.name ?? '')"
      message="For a study created before sharing existed, or whose owner left. The new owner gets full access."
      confirmLabel="Name owner"
      [problems]="claimId() ? [] : ['Choose the new owner from the members list.']"
      [busy]="busy()"
      [error]="claimError()"
      (confirmed)="claim($event)"
      (cancelled)="claiming.set(null)"
    >
      @if (claiming(); as c) {
        <p class="muted small">
          Current owner: {{ personText(c.ownerDisplayName, c.ownerAdminUserId, 'none') }}.
        </p>
        <app-rs-owner-picker [studyId]="c.id" (picked)="onOwnerPicked($event)" />
      }
    </app-rs-reason-dialog>
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      :host {
        padding-bottom: 2rem;
      }
      .anchor:focus {
        outline: none;
      }
      .anchor:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: var(--rk-radius, 10px);
      }
      .note {
        margin: 0;
        border-left-width: 3px;
        background: var(--rk-surface-sunken, transparent);
        border-radius: 0 6px 6px 0;
      }
      .seg {
        display: inline-flex;
        gap: 0;
      }
      .seg .btn {
        border-radius: 0;
      }
      .seg .btn:first-child {
        border-radius: 999px 0 0 999px;
      }
      .seg .btn:last-child {
        border-radius: 0 999px 999px 0;
        margin-left: -1px;
      }
      .seg .btn.on {
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border-color: var(--rk-hairline-strong, var(--border));
        font-weight: 600;
      }
      .switches {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
        gap: 0 16px;
      }
      .sw-row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 10px;
        align-items: start;
        padding: 8px 4px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
        cursor: pointer;
        min-width: 0;
      }
      .sw-row--off {
        cursor: default;
      }
      .sw-row--changed {
        background: color-mix(in srgb, var(--accent) 6%, transparent);
      }
      .sw-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        font-size: 13px;
      }
      .sw-state {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
      }
      /* The checkbox painted as a switch; it stays a real checkbox (keyboard, screen readers, tests). */
      .sw {
        appearance: none;
        -webkit-appearance: none;
        width: 30px;
        height: 18px;
        margin: 1px 0 0;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        background: var(--bg-tertiary, var(--bg-secondary));
        position: relative;
        cursor: inherit;
        flex: none;
      }
      .sw::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--text-secondary);
        transition: transform var(--dur-fast, 150ms) var(--ease-out-soft, ease-out);
      }
      .sw:checked {
        background: var(--accent);
        border-color: var(--accent);
      }
      .sw:checked::after {
        transform: translateX(12px);
        background: #fff;
      }
      .sw:disabled {
        opacity: 0.6;
      }
      .sw:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        .sw::after {
          transition: none;
        }
      }
      .savebar {
        position: sticky;
        bottom: 0;
        z-index: 2;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        margin-top: 10px;
        padding: 8px 10px;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
      }
      .savebar-acts {
        display: flex;
        gap: 6px;
      }
      .rk-table-wrap {
        border: 1px solid var(--rk-hairline, var(--border));
      }
      .nowrap {
        white-space: nowrap;
      }
      .wrap {
        min-width: 10rem;
        overflow-wrap: anywhere;
      }
      .acts {
        white-space: nowrap;
        text-align: right;
      }
      .acts .btn + .btn {
        margin-left: 4px;
      }
      .qb {
        display: inline-block;
      }
      .rform {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        margin-top: 8px;
      }
      .pager-acts {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
      }
      .inline {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        margin-left: 8px;
      }
      .links,
      .hints {
        margin: 0;
        padding-left: 1.1rem;
        display: grid;
        gap: 4px;
        font-size: 13px;
      }
      .links {
        list-style: none;
        padding-left: 0;
      }
      .links a {
        color: var(--accent);
        text-decoration: none;
      }
      .links a:hover {
        text-decoration: underline;
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .cons {
        margin: 0;
        display: grid;
        gap: 2px;
        font-size: 13px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 0;
      }
    `,
  ],
})
export class GovernancePageComponent implements OnInit {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly studio = inject(ResearchStudioApiService);
  private readonly auth = inject(AuthService);

  readonly trail: readonly RkCrumb[] = [
    { label: 'Research Studio', route: '/research-studio' },
    { label: 'Research governance' },
  ];
  readonly versionText = policyVersionText;
  readonly utc = (v: string | null | undefined, withTime = true) => govUtc(v, withTime);
  /** When the policy was last read successfully (the KPI strip's as-of). */
  readonly readAt = signal<string | null>(null);
  /** A refresh failed while earlier data stays on screen. */
  readonly refreshError = signal<string | null>(null);
  readonly refreshing = computed(
    () =>
      this.policy().status === 'loading' ||
      this.quarantines().status === 'loading' ||
      this.policyBusy() ||
      this.quarantinesBusy(),
  );
  private readonly policyBusy = signal(false);
  private readonly quarantinesBusy = signal(false);
  readonly ruleTouched = signal(false);

  readonly flags = POLICY_FLAGS;
  readonly timeframes = DATASET_TIMEFRAMES;
  readonly withdrawWord = CONSENT_WITHDRAWAL_WORD;
  readonly visText = visibilityText;
  readonly qBadge = quarantineBadge;

  readonly isManager = computed(() => this.auth.hasPermission('studio.manage'));
  readonly policy = signal<PanelState<ResearchDataPolicy>>(LOADING);
  readonly quarantines = signal<PanelState<ResearchQuarantine[]>>(LOADING);
  /** Engine `GET quarantines/summary`: counts over every quarantine the caller can see (null until read or on failure). */
  readonly quarantineSummary = signal<QuarantineSummary | null>(null);
  readonly studies = signal<PanelState<ResearchStudySummary[]>>(IDLE);
  readonly studiesTotal = signal(0);
  readonly pageSizes = STUDY_PAGE_SIZES;
  readonly studyPage = signal(1);
  readonly studyPageSize = signal<number>(STUDY_PAGE_SIZES[0]);
  /** The applied search (`ResearchStudyFilter.Search`) and what is typed. */
  readonly studySearch = signal('');
  readonly studySearchInput = signal('');
  readonly includeArchived = signal(true);
  readonly studiesWindow = computed(() =>
    pageWindow(
      this.studiesTotal(),
      this.studyPage(),
      this.studyPageSize(),
      this.studies().data?.length ?? 0,
    ),
  );
  readonly studiesWindowText = computed(() => pageWindowText(this.studiesWindow()));
  readonly studiesEmptyText = computed(() =>
    this.studySearch()
      ? `No study matches “${this.studySearch()}”.`
      : 'The organisation has no studies.',
  );
  private studiesSub: { unsubscribe(): void } | null = null;
  readonly openOnly = signal(true);
  readonly busy = signal(false);

  readonly draft = signal<PolicyDraft | null>(null);
  readonly policyConfirm = signal(false);
  readonly policyError = signal<string | null>(null);
  readonly policyMessage = signal<string | null>(null);

  readonly ruleForm = signal<SetDatasetRightRequest | null>(null);
  readonly editingRule = signal<ResearchDatasetRight | null>(null);
  readonly ruleError = signal<string | null>(null);
  readonly ruleConfirm = signal<string | null>(null);
  readonly removing = signal<ResearchDatasetRight | null>(null);

  readonly claiming = signal<ResearchStudySummary | null>(null);
  readonly claimId = signal<number | null>(null);
  /** The member picked in the owner picker (named in the confirmation message). */
  readonly claimName = signal<string | null>(null);
  readonly personText = personText;
  readonly claimError = signal<string | null>(null);
  readonly claimMessage = signal<string | null>(null);

  readonly change = computed(() => {
    const d = this.policy().data;
    const draft = this.draft();
    return d && draft
      ? policyChange(d.policy, draft)
      : { narrowed: [], widened: [], withdrawsConsent: false };
  });
  readonly policyDirty = computed(
    () => this.change().narrowed.length + this.change().widened.length > 0,
  );
  readonly policyMessageText = computed(() => {
    const c = this.change();
    const label = (k: PolicyFlag) => POLICY_FLAGS.find((f) => f.key === k)?.label ?? k;
    const parts: string[] = [];
    if (c.withdrawsConsent)
      parts.push(
        'Withdrawing research consent QUARANTINES ALL of the organisation’s research at once and stops every notebook.',
      );
    if (c.narrowed.length)
      parts.push(`Narrowed (applies at once): ${c.narrowed.map(label).join(', ')}.`);
    if (c.widened.length) parts.push(`Widened: ${c.widened.map(label).join(', ')}.`);
    return parts.join(' ');
  });
  readonly changeSummary = computed(() => policyChangeSummary(this.change()));
  readonly openCount = computed(() =>
    (this.quarantines().data ?? []).reduce((n, q) => n + (q.state === 'Open' ? 1 : 0), 0),
  );
  readonly removal = computed(() => {
    const r = this.removing();
    return r ? ruleRemoval(this.policy().data?.datasetRights ?? [], r) : null;
  });

  /** The strip: only figures the policy read (and, for managers, the studies page) actually sent. */
  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.policy().data;
    if (!d) return [];
    const p = d.policy;
    const exp = flagsOn(p, EXPORT_FLAGS);
    const feat = flagsOn(p, FEATURE_FLAGS);
    const rules = d.datasetRights;
    const optedOut = rules.filter((r) => !r.allowResearch).length;
    const licensed = rules.filter((r) => r.licensed).length;
    const out: RkKpi[] = [
      {
        label: 'Research consent',
        value: p.allowResearchUse ? 'Given' : 'Withdrawn',
        tone: p.allowResearchUse ? undefined : 'bad',
        caption: !p.allowResearchUse
          ? p.consentWithdrawnAtUtc
            ? `since ${govUtc(p.consentWithdrawnAtUtc)}`
            : 'since: not sent'
          : p.version === 0
            ? 'the default (policy never set)'
            : `policy version ${p.version}`,
        testId: 'rs-gov-kpi-consent',
      },
      {
        label: 'Exports allowed',
        value: `${exp.on} of ${exp.total}`,
        caption: exp.off.length
          ? `off: ${exp.off.join(', ')}`
          : 'rows, weights and inputs may leave',
        testId: 'rs-gov-kpi-exports',
      },
      {
        label: 'Research features on',
        value: `${feat.on} of ${feat.total}`,
        caption: feat.off.length
          ? `off: ${feat.off.join(', ')}`
          : 'sharing, proposals, schedules, notebooks',
        testId: 'rs-gov-kpi-features',
      },
      {
        label: 'Dataset rules',
        value: rules.length,
        unit: rules.length === 1 ? 'rule' : 'rules',
        caption: `${optedOut} opted out · ${licensed} licensed`,
        tone: optedOut > 0 ? 'warn' : undefined,
        testId: 'rs-gov-kpi-rules',
      },
      {
        label: 'Open quarantines',
        value: d.openQuarantines,
        caption:
          d.openQuarantines > 0 ? 'awaiting review — first section below' : 'nothing to review',
        tone: d.openQuarantines > 0 ? 'warn' : undefined,
        testId: 'rs-gov-kpi-open',
      },
    ];
    // Counted by the engine over every study the caller can see (all of them for a research manager), not a page.
    const sum = this.quarantineSummary();
    if (sum) {
      const held = sum.studiesQuarantined;
      const partly = sum.studiesPartiallyQuarantined;
      out.push({
        label: 'Studies quarantined',
        value: held,
        unit: held === 1 ? 'study' : 'studies',
        caption: `of the ${sum.studiesVisible} ${sum.wholeOrganisation ? 'in the organisation' : 'you can see'} · ${partly} partly`,
        tone: held > 0 ? 'bad' : partly > 0 ? 'warn' : undefined,
        testId: 'rs-gov-kpi-studies',
      });
    }
    return out;
  });
  readonly kpiSource = computed(() => {
    const p = this.policy().data?.policy;
    return p ? `engine data-policy · ${policyVersionText(p)}` : null;
  });

  /** At most three derived hints, most consequential first, from the records on screen only. */
  readonly hints = computed(() => {
    const d = this.policy().data;
    if (!d) return [];
    const out: string[] = [];
    if (!d.policy.allowResearchUse)
      out.push(
        'Research consent is withdrawn: all of the organisation’s research is quarantined and notebooks stay stopped until consent is given again.',
      );
    if (d.openQuarantines > 0)
      out.push(
        `${d.openQuarantines} quarantine${d.openQuarantines === 1 ? '' : 's'} wait for review: clear once the cause no longer holds, or confirm to keep the subject out of use for good.`,
      );
    const optedOut = d.datasetRights.filter((r) => !r.allowResearch);
    if (optedOut.length)
      out.push(
        `${optedOut.length} dataset rule${optedOut.length === 1 ? ' opts' : 's opt'} data out of research (${optedOut
          .map((r) => `${r.symbol} ${r.timeframe}`)
          .join(', ')}): studies reading it stay quarantined while the rule holds.`,
      );
    const exp = flagsOn(d.policy, EXPORT_FLAGS);
    if (exp.off.length)
      out.push(`Exports and shares withhold: ${exp.off.join(', ').toLowerCase()}.`);
    return out.slice(0, 3);
  });

  canSee(path: string): boolean {
    return this.auth.canSeePath(path);
  }
  canOpenOps(): boolean {
    return (
      this.auth.canSeePath('/research-studio/ops') &&
      this.auth.hasPermission('platform.research.manage')
    );
  }

  isChanged(k: PolicyFlag): boolean {
    const c = this.change();
    return c.narrowed.includes(k) || c.widened.includes(k);
  }

  flagChip(k: PolicyFlag, on: boolean): RkState {
    if (k === 'allowResearchUse')
      return on ? { tone: 'ok', label: 'Given' } : { tone: 'bad', label: 'Withdrawn' };
    return on ? { tone: 'ok', label: 'Allowed' } : { tone: 'neutral', label: 'Off' };
  }

  setOpenOnly(on: boolean): void {
    if (on === this.openOnly()) return;
    this.openOnly.set(on);
    this.loadQuarantines();
  }

  goToQueue(): void {
    const el = document.getElementById('rs-gov-queue');
    el?.scrollIntoView({ block: 'start' });
    el?.focus({ preventScroll: true });
  }

  refreshAll(): void {
    this.refreshError.set(null);
    this.loadPolicy(true);
    this.loadQuarantines(true);
    if (this.isManager()) this.loadStudies();
  }
  readonly sortedRules = computed(() =>
    [...(this.policy().data?.datasetRights ?? [])].sort(
      (a, b) =>
        ruleSpecificity(b) - ruleSpecificity(a) ||
        a.symbol.localeCompare(b.symbol) ||
        a.timeframe.localeCompare(b.timeframe),
    ),
  );
  readonly ruleProblems = computed(() => {
    const f = this.ruleForm();
    return f ? datasetRuleProblems(f) : [];
  });

  ngOnInit(): void {
    this.loadPolicy();
    this.loadQuarantines();
    if (this.isManager()) this.loadStudies();
  }

  /**
   * Reads the policy. `refresh` keeps what is on screen while the read runs, and keeps it (with a "could not refresh"
   * note) when the read fails; unsaved switch changes survive a refresh.
   */
  loadPolicy(refresh = false): void {
    const keep = refresh && !!this.policy().data;
    if (keep) this.policyBusy.set(true);
    else this.policy.set(LOADING);
    this.gov.dataPolicy().subscribe({
      next: (r) => {
        this.policyBusy.set(false);
        const next = envelopeState(r, 'The data-use policy could not be loaded.', () => false);
        if (keep && !next.data) {
          this.refreshError.set(next.message ?? 'The data-use policy could not be loaded.');
          return;
        }
        const dirty = this.policyDirty();
        this.policy.set(next);
        if (next.data) this.readAt.set(new Date().toISOString());
        if (!keep || !dirty) this.resetDraft();
      },
      error: (e: unknown) => {
        this.policyBusy.set(false);
        const failed = failureState<ResearchDataPolicy>(
          e,
          'The data-use policy could not be loaded.',
        );
        if (keep)
          this.refreshError.set(failed.message ?? 'The data-use policy could not be loaded.');
        else this.policy.set(failed);
      },
    });
  }

  /** The engine's quarantine counts (every page); a failure leaves the KPI out rather than guessing. */
  loadQuarantineSummary(): void {
    this.gov.quarantineSummary().subscribe({
      next: (r) => this.quarantineSummary.set(r.status && r.data ? r.data : null),
      error: () => this.quarantineSummary.set(null),
    });
  }

  loadQuarantines(refresh = false): void {
    this.loadQuarantineSummary();
    const keep = refresh && !!this.quarantines().data;
    if (keep) this.quarantinesBusy.set(true);
    else this.quarantines.set(LOADING);
    this.gov.quarantines({ openOnly: this.openOnly() }).subscribe({
      next: (r) => {
        this.quarantinesBusy.set(false);
        const next = envelopeState(r, 'The quarantines could not be loaded.');
        if (keep && next.status !== 'ready' && next.status !== 'empty') {
          this.refreshError.set(next.message ?? 'The quarantines could not be loaded.');
          return;
        }
        this.quarantines.set(next);
      },
      error: (e: unknown) => {
        this.quarantinesBusy.set(false);
        const failed = failureState<ResearchQuarantine[]>(
          e,
          'The quarantines could not be loaded.',
        );
        if (keep) this.refreshError.set(failed.message ?? 'The quarantines could not be loaded.');
        else this.quarantines.set(failed);
      },
    });
  }

  /** One page of every study the manager can open (a new page cancels the previous request). */
  loadStudies(): void {
    this.studiesSub?.unsubscribe();
    this.studies.set(LOADING);
    this.studiesSub = this.studio
      .list(
        studiesRequest({
          page: this.studyPage(),
          pageSize: this.studyPageSize(),
          search: this.studySearch(),
          includeArchived: this.includeArchived(),
        }),
      )
      .subscribe({
        next: (r) => {
          if (!r.status || !r.data) {
            const failed = envelopeState(r, 'The studies could not be loaded.');
            this.studies.set({ status: failed.status, data: null, message: failed.message });
            return;
          }
          const total = r.data.pager?.totalItemCount ?? r.data.data.length;
          this.studiesTotal.set(total);
          // A page past the end (rows removed since): go to the last page that exists.
          const pages = Math.max(1, Math.ceil(total / this.studyPageSize()));
          if (!r.data.data.length && total > 0 && this.studyPage() > pages) {
            this.studyPage.set(pages);
            this.loadStudies();
            return;
          }
          this.studies.set(
            r.data.data.length
              ? { status: 'ready', data: r.data.data, message: null }
              : { status: 'empty', data: [], message: null },
          );
        },
        error: (e: unknown) =>
          this.studies.set(failureState(e, 'The studies could not be loaded.')),
      });
  }

  goStudies(page: number): void {
    const p = Math.min(Math.max(1, page), this.studiesWindow().pages);
    if (p === this.studyPage() && this.studies().status === 'ready') return;
    this.studyPage.set(p);
    this.loadStudies();
  }

  setStudyPageSize(n: number): void {
    this.studyPageSize.set(Number(n));
    this.studyPage.set(1);
    this.loadStudies();
  }

  searchStudies(): void {
    this.studySearch.set(this.studySearchInput().trim());
    this.studyPage.set(1);
    this.loadStudies();
  }

  clearStudySearch(): void {
    this.studySearchInput.set('');
    this.searchStudies();
  }

  setIncludeArchived(on: boolean): void {
    this.includeArchived.set(on);
    this.studyPage.set(1);
    this.loadStudies();
  }

  resetDraft(): void {
    const p = this.policy().data?.policy;
    if (!p) return;
    const req = policyRequest(p);
    const d = {} as PolicyDraft;
    for (const f of POLICY_FLAGS) d[f.key] = req[f.key];
    this.draft.set(d);
  }

  setFlag(k: PolicyFlag, v: boolean): void {
    this.draft.update((d) => (d ? { ...d, [k]: v } : d));
  }

  askPolicy(): void {
    if (!this.policyDirty() || !this.isManager()) return;
    this.policyError.set(null);
    this.policyMessage.set(null);
    this.policyConfirm.set(true);
  }

  savePolicy(reason: string): void {
    const d = this.policy().data;
    const draft = this.draft();
    if (!d || !draft) return;
    this.busy.set(true);
    this.gov.setDataPolicy({ ...draft, expectedVersion: d.policy.version, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (!r.status) {
          this.policyError.set(r.message ?? 'The policy was not changed.');
          return;
        }
        this.policyConfirm.set(false);
        this.policyMessage.set(r.message ?? 'Policy saved.');
        this.loadPolicy();
        this.loadQuarantines();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.policyError.set(writeFailure(e, 'The policy was not changed.').message);
      },
    });
  }

  newRule(): void {
    this.editingRule.set(null);
    this.ruleError.set(null);
    this.ruleTouched.set(false);
    this.ruleForm.set({
      symbol: '',
      timeframe: '*',
      allowResearch: true,
      licensed: false,
      allowRowLevelExport: true,
      licenseRef: '',
      note: '',
      expectedVersion: 0,
    });
  }

  editRule(r: ResearchDatasetRight): void {
    this.editingRule.set(r);
    this.ruleError.set(null);
    this.ruleTouched.set(false);
    this.ruleForm.set({
      symbol: r.symbol,
      timeframe: r.timeframe,
      allowResearch: r.allowResearch,
      licensed: r.licensed,
      allowRowLevelExport: r.allowRowLevelExport,
      licenseRef: r.licenseRef ?? '',
      note: r.note ?? '',
      expectedVersion: r.version,
    });
  }

  patchRule(p: Partial<SetDatasetRightRequest>): void {
    this.ruleTouched.set(true);
    this.ruleForm.update((f) => (f ? { ...f, ...p } : f));
  }

  closeRule(): void {
    this.ruleForm.set(null);
    this.editingRule.set(null);
    this.ruleTouched.set(false);
  }

  /** Saves the rule; a rule that opts data out (quarantining its readers) is confirmed first. */
  saveRule(confirmed = false): void {
    const f = this.ruleForm();
    if (!f || this.ruleProblems().length || this.busy()) return;
    const body: SetDatasetRightRequest = {
      ...f,
      symbol: f.symbol.trim().toUpperCase() === '*' ? '*' : f.symbol.trim().toUpperCase(),
      licenseRef: f.licenseRef?.trim() || null,
      note: f.note?.trim() || null,
    };
    const consequence = datasetRuleConsequence(this.editingRule(), body);
    if (!confirmed && consequence && !body.allowResearch) {
      this.ruleConfirm.set(consequence);
      return;
    }
    this.busy.set(true);
    this.ruleError.set(null);
    this.gov.setDatasetRight(body).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.ruleConfirm.set(null);
        if (!r.status) {
          this.ruleError.set(r.message ?? 'The rule was not saved.');
          return;
        }
        this.ruleForm.set(null);
        this.editingRule.set(null);
        this.policyMessage.set(r.message ?? 'Rule saved.');
        this.loadPolicy();
        this.loadQuarantines();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.ruleConfirm.set(null);
        this.ruleError.set(writeFailure(e, 'The rule was not saved.').message);
      },
    });
  }

  removeRule(): void {
    const r = this.removing();
    if (!r) return;
    this.busy.set(true);
    this.gov.removeDatasetRight(r.id, r.version).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.removing.set(null);
        this.policyMessage.set(res.status ? (res.message ?? 'Rule removed.') : null);
        if (!res.status) this.ruleError.set(res.message ?? 'The rule was not removed.');
        this.loadPolicy();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.removing.set(null);
        this.ruleError.set(writeFailure(e, 'The rule was not removed.').message);
      },
    });
  }

  askClaim(s: ResearchStudySummary): void {
    this.claimError.set(null);
    this.claimMessage.set(null);
    this.claimId.set(null);
    this.claimName.set(null);
    this.claiming.set(s);
  }

  onOwnerPicked(c: StudyOwnerCandidate | null): void {
    this.claimId.set(c?.adminUserId ?? null);
    this.claimName.set(c ? ownerCandidateName(c) : null);
  }

  claim(reason: string): void {
    const s = this.claiming();
    const id = this.claimId();
    if (!s || !id) return;
    this.busy.set(true);
    this.gov.claimOwner(s.id, id, reason).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (!r.status) {
          this.claimError.set(r.message ?? 'The owner was not changed.');
          return;
        }
        this.claiming.set(null);
        this.claimMessage.set(
          r.message ?? `Study #${s.id} now belongs to ${this.claimName() ?? `user #${id}`}.`,
        );
        this.loadStudies();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.claimError.set(writeFailure(e, 'The owner was not changed.').message);
      },
    });
  }
}
