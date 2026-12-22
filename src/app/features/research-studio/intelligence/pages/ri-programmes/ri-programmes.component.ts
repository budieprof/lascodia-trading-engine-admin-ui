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
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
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
import {
  POLICY_FIELDS,
  compactNumber,
  defaultSpec,
  draftFromPolicy,
  isVersionConflict,
  levelLabel,
  mandateTone,
  policyDiff,
  policyProblems,
  programmeTone,
  typedMatches,
  type PolicyDraft,
} from '../../model/ri-logic';
import { allowedLevels, budgetSummary, specSummary } from '../../model/ri-mandates';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import { RiDiscoverySharesComponent } from '../../components/ri-discovery-shares/ri-discovery-shares.component';
import {
  AUTONOMY_LEVELS,
  MANDATE_STATUSES,
  PROGRAMME_STATUSES,
  type MandateSpec,
  type ResearchAutonomyChange,
  type ResearchIdentity,
  type ResearchMandate,
  type ResearchPolicy,
  type ResearchProgramme,
  type ResearchProgrammeDefinition,
} from '../../types/ri.types';
import { RiMandateFormComponent } from '../ri-mandate-detail/ri-mandate-form.component';
import { RiWatchesEditorComponent } from '../ri-programme-detail/ri-watches-editor.component';
import {
  programmeState,
  watchProblems,
  watchesOf,
  type WatchRow,
} from '../../model/ri-programme-watch';

const PAGE = 20;
const pagedEmpty = <T>(d: PagedData<T>) => !d.data?.length;

/**
 * Programmes & mandates (plan §7 "zero-touch": the standing research policy, programmes, mandates; FR-11/13/22). The
 * system runs on the policy's safe DEFAULTS and the Director issues mandates within it; everything a person can do here
 * is optional. `intel.mandate` holders may change the policy (reviewed diff + reason + typed "CHANGE POLICY"), create a
 * programme, install a built-in one, and issue a mandate (checked against the policy's effective limits, typed "ISSUE").
 * Agents can never change the policy.
 */
@Component({
  selector: 'app-ri-programmes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiWatchesEditorComponent,
    TypedConfirmComponent,
    RiMandateFormComponent,
    RiDiscoverySharesComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-programmes-notice"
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

    <!-- ── Autonomy ── -->
    <section
      class="panel"
      aria-labelledby="ri-programmes-autonomy"
      data-testid="ri-programmes-autonomy"
    >
      <div class="panel__head">
        <h2 id="ri-programmes-autonomy">Autonomy</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
      </div>
      <p class="muted small">
        Levels are earned and lost automatically by measured criteria (plan §7.4); the policy only
        sets the ceiling.
      </p>
      @if (policy(); as p) {
        <p data-testid="ri-programmes-maxlevel">
          Ceiling: <strong>{{ levelLabel(p.effective.maxLevel) }}</strong>
          @if (p.effective.maxLevel !== p.maxLevel) {
            <span class="muted small">(policy {{ p.maxLevel }}, bounded by the platform)</span>
          }
        </p>
      }
      <app-rs-panel-state
        [state]="identitiesState()"
        emptyText="No agent identities yet."
        (retry)="loadIdentities()"
      />
      @if (identitiesState().data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-programmes-identities">
            <caption class="sr-only">
              Agent identities and their earned level
            </caption>
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Identity</th>
                <th scope="col">Level</th>
                <th scope="col">Active</th>
                <th scope="col">Reconciled</th>
              </tr>
            </thead>
            <tbody>
              @for (i of identitiesState().data!; track i.clientId) {
                <tr>
                  <th scope="row">{{ i.role }}</th>
                  <td>
                    <code>{{ i.clientId }}</code>
                  </td>
                  <td>{{ i.level }}</td>
                  <td>{{ i.isActive ? 'yes' : 'no' }}</td>
                  <td>{{ i.reconciledAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      <h3>Promotion and demotion history</h3>
      <app-rs-panel-state
        [state]="autonomyState()"
        emptyText="No level change recorded yet."
        (retry)="loadAutonomy()"
      />
      @if (autonomyState().data?.length) {
        <ul class="plain small" data-testid="ri-programmes-autonomy-rows">
          @for (c of autonomyState().data!.slice(0, 15); track c.id) {
            <li>
              <span [class]="c.kind === 'Demoted' ? 'tone-bad' : 'tone-ok'">{{ c.kind }}</span>
              {{ c.subject }} {{ c.subjectKey }}: {{ c.fromLevel }} → {{ c.toLevel }} ({{
                c.atUtc | date: 'd MMM y, HH:mm' : 'UTC'
              }}
              UTC) — {{ c.reason }}
            </li>
          }
        </ul>
      }
    </section>

    <!-- ── Standing research policy ── -->
    <section
      class="panel"
      aria-labelledby="ri-programmes-policy"
      data-testid="ri-programmes-policy"
    >
      <h2 id="ri-programmes-policy">Standing research policy</h2>
      <p class="muted small">
        Optional: research runs on these values whether or not anyone changes them (safe defaults
        apply until a person does). Agents — the Director included — can never change the policy;
        every mandate stays inside it. Effective = the lower of the policy and the platform
        ceilings.
      </p>
      <app-rs-panel-state
        [state]="policyState()"
        emptyText="The engine returned no policy."
        (retry)="loadPolicy()"
      />
      @if (policy(); as p) {
        <dl class="kv">
          <dt>Research</dt>
          <dd [class.bad]="!p.enabled || p.paused" data-testid="ri-programmes-policy-enabled">
            {{ !p.enabled ? 'Off for this organisation' : p.paused ? 'Paused' : 'On' }}
            @if (p.pausedReason) {
              — “{{ p.pausedReason }}”
            }
            @if (!p.effective.platformEnabled) {
              <span class="tone-warn"> · agents switched off platform-wide</span>
            }
          </dd>
          <dt>Maximum level</dt>
          <dd>{{ p.maxLevel }} (effective {{ p.effective.maxLevel }})</dd>
          <dt>Allowed instruments</dt>
          <dd>
            {{
              p.effective.allowedInstruments.length
                ? p.effective.allowedInstruments.join(', ')
                : 'any'
            }}
          </dd>
          <dt>Allowed families</dt>
          <dd>
            {{
              p.effective.allowedFamilies.length ? p.effective.allowedFamilies.join(', ') : 'any'
            }}
          </dd>
          <dt>Disabled tools</dt>
          <dd>
            {{ p.effective.disabledTools.length ? p.effective.disabledTools.join(', ') : 'none' }}
          </dd>
          <dt>Daily briefing</dt>
          <dd data-testid="ri-programmes-policy-briefing">
            at {{ hour(p.briefingLocalHour) }} in {{ p.briefingTimeZoneId }}
          </dd>
          <dt>Confirmation threshold</dt>
          <dd>deflated significance ≥ {{ p.confirmationMinDeflatedSignificance }}</dd>
          <dt>Research-origin risk caps</dt>
          <dd data-testid="ri-programmes-policy-caps">
            all research strategies ≤ {{ p.researchRiskSharePct }} % of account risk;
            {{ p.researchInitialLotCap }} lot cap for the first
            {{ p.researchInitialLotCapDays }} live days; drawdown auto-pause
            {{ p.researchDrawdownAutoPause ? 'on' : 'off' }}
          </dd>
          <dt>Research deployment</dt>
          <dd [class.bad]="p.deploymentHalted" data-testid="ri-programmes-policy-deployment">
            {{ p.deploymentHalted ? 'HALTED (Autonomous deployment page)' : 'Running' }}
          </dd>
          <dt>Version</dt>
          <dd>
            policy v{{ p.policyVersion }} · updated by {{ p.updatedBy }}
            {{ p.updatedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
          </dd>
        </dl>
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-programmes-policy-values">
            <caption class="sr-only">
              Policy values: stored and effective
            </caption>
            <thead>
              <tr>
                <th scope="col">Setting</th>
                <th scope="col">Stored</th>
                <th scope="col">Effective</th>
              </tr>
            </thead>
            <tbody>
              @for (f of fields; track f.key) {
                <tr>
                  <th scope="row">{{ f.label }}</th>
                  <td>{{ fmt(stored(p, f.key)) }}{{ f.unit ? ' ' + f.unit : '' }}</td>
                  <td
                    [class.tone-warn]="
                      effective(p, f.key) !== null && effective(p, f.key) !== stored(p, f.key)
                    "
                  >
                    {{ effective(p, f.key) === null ? '—' : fmt(effective(p, f.key)) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (!canMandate()) {
          <p class="muted small" data-testid="ri-programmes-policy-readonly">
            Changing the policy needs <code>intel.mandate</code>.
          </p>
        } @else if (!draft()) {
          <button
            type="button"
            class="btn"
            data-testid="ri-programmes-policy-edit"
            (click)="editPolicy()"
          >
            Change the policy…
          </button>
        } @else {
          <div class="panel" data-testid="ri-programmes-policy-form">
            <h3>Change the standing policy</h3>
            <div class="grid2">
              <label class="row small">
                <input
                  type="checkbox"
                  [ngModel]="draft()!.enabled"
                  (ngModelChange)="patchDraft({ enabled: $event })"
                />
                Research enabled for this organisation
              </label>
              <label class="col">
                Maximum autonomy level
                <select
                  [ngModel]="draft()!.maxLevel"
                  (ngModelChange)="patchDraft({ maxLevel: $event })"
                >
                  @for (l of levels; track l) {
                    <option [value]="l">{{ levelLabel(l) }}</option>
                  }
                </select>
              </label>
              @for (f of fields; track f.key) {
                @if (f.key === 'briefingLocalHour') {
                  <label class="col">
                    {{ f.label }}
                    <select
                      [ngModel]="draft()!.numbers[f.key]"
                      (ngModelChange)="patchNumber(f.key, $event)"
                      data-testid="ri-programmes-policy-briefingLocalHour"
                    >
                      @for (h of hours; track h) {
                        <option [ngValue]="h">{{ hour(h) }}</option>
                      }
                    </select>
                  </label>
                } @else {
                  <label class="col">
                    {{ f.label }}{{ f.unit ? ' (' + f.unit + ')' : '' }}
                    <input
                      class="input"
                      type="number"
                      [min]="f.min"
                      [max]="f.max"
                      [step]="f.step ?? 1"
                      [ngModel]="draft()!.numbers[f.key]"
                      (ngModelChange)="patchNumber(f.key, $event)"
                      [attr.data-testid]="'ri-programmes-policy-' + f.key"
                    />
                  </label>
                }
              }
              <label class="col">
                Briefing time zone (IANA, e.g. Europe/London)
                <input
                  class="input"
                  maxlength="64"
                  [ngModel]="draft()!.briefingTimeZoneId"
                  (ngModelChange)="patchDraft({ briefingTimeZoneId: $event })"
                  data-testid="ri-programmes-policy-tz"
                />
              </label>
              <label class="row small">
                <input
                  type="checkbox"
                  [ngModel]="draft()!.researchDrawdownAutoPause"
                  (ngModelChange)="patchDraft({ researchDrawdownAutoPause: $event })"
                  data-testid="ri-programmes-policy-ddpause"
                />
                Pause a research strategy automatically on a drawdown beyond its predicted interval
              </label>
              <label class="col">
                Allowed instruments (empty = any)
                <input
                  class="input"
                  [ngModel]="draft()!.allowedInstruments"
                  (ngModelChange)="patchDraft({ allowedInstruments: $event })"
                />
              </label>
              <label class="col">
                Allowed outcome families (empty = any)
                <input
                  class="input"
                  [ngModel]="draft()!.allowedFamilies"
                  (ngModelChange)="patchDraft({ allowedFamilies: $event })"
                />
              </label>
            </div>
            <label class="col">
              Promotion criteria (JSON; empty = defaults)
              <textarea
                rows="3"
                [ngModel]="draft()!.promotionCriteriaJson"
                (ngModelChange)="patchDraft({ promotionCriteriaJson: $event })"
              ></textarea>
            </label>
            @if (diff().problems.length) {
              <ul class="small tone-bad" role="alert" data-testid="ri-programmes-policy-problems">
                @for (x of diff().problems; track x) {
                  <li>{{ x }}</li>
                }
              </ul>
            }
            <h4>Review</h4>
            @if (diff().changes.length) {
              <ul class="plain small" data-testid="ri-programmes-policy-diff">
                @for (c of diff().changes; track c.label) {
                  <li>
                    {{ c.label }}: {{ c.before }} → <strong>{{ c.after }}</strong>
                  </li>
                }
              </ul>
            } @else {
              <p class="muted small" role="status">Nothing changed yet.</p>
            }
            <div class="row">
              <button type="button" class="btn" (click)="draft.set(null)">Cancel</button>
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="!diff().changes.length || !!diff().problems.length"
                data-testid="ri-programmes-policy-review"
                (click)="openPolicyDialog()"
              >
                Save changes…
              </button>
            </div>
          </div>
        }
      }
      @if (policy(); as dp) {
        <app-ri-discovery-shares
          [policy]="dp"
          [canEdit]="canMandate()"
          (changedPolicy)="policyState.set({ status: 'ready', data: $event, message: null })"
          (conflict)="loadPolicy()"
        />
      }
    </section>

    <!-- ── Programmes ── -->
    <section class="panel" aria-labelledby="ri-programmes-list-h">
      <h2 id="ri-programmes-list-h">Programmes</h2>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="progStatus()"
            (ngModelChange)="progStatus.set($event); progPage.set(1); loadProgrammes()"
            data-testid="ri-programmes-status-filter"
          >
            <option value="">All</option>
            @for (s of programmeStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
      </div>
      <app-rs-panel-state
        [state]="programmesState()"
        emptyText="No programmes yet."
        (retry)="loadProgrammes()"
      />
      @if (programmesState().data?.data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-programmes-list">
            <caption class="sr-only">
              Research programmes
            </caption>
            <thead>
              <tr>
                <th scope="col">Programme</th>
                <th scope="col">Status</th>
                <th scope="col">Level</th>
                <th scope="col">Owner</th>
                <th scope="col">Mandate</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              @for (p of programmesState().data!.data; track p.id) {
                <tr>
                  <th scope="row">
                    <a [routerLink]="[p.id]">#{{ p.id }} {{ p.name }}</a>
                    @if (p.definitionKey) {
                      <span
                        class="pill small"
                        [attr.title]="'Installed from the built-in definition ' + p.definitionKey"
                      >
                        built-in <code>{{ p.definitionKey }}</code>
                      </span>
                    }
                    <div class="small muted clip">{{ p.question }}</div>
                  </th>
                  <td [class]="'tone-' + pTone(p.status)">{{ p.status }}</td>
                  <td>{{ p.level }}</td>
                  <td class="small">{{ p.owner }}</td>
                  <td>
                    @if (p.mandateId) {
                      <a [routerLink]="['../mandates', p.mandateId]">#{{ p.mandateId }}</a>
                    } @else {
                      —
                    }
                  </td>
                  <td class="small" [attr.data-testid]="'ri-programmes-state-' + p.id">
                    @for (line of stateLines(p); track line) {
                      <div>{{ line }}</div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="progPage() <= 1"
            (click)="progPage.set(progPage() - 1); loadProgrammes()"
          >
            Previous
          </button>
          <span class="small"
            >Page {{ progPage() }} of
            {{ pages(programmesState().data!.pager.totalItemCount) }}</span
          >
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="progPage() >= pages(programmesState().data!.pager.totalItemCount)"
            (click)="progPage.set(progPage() + 1); loadProgrammes()"
          >
            Next
          </button>
        </div>
      }

      @if (canMandate()) {
        @if (!creating()) {
          <button
            type="button"
            class="btn"
            data-testid="ri-programmes-create-open"
            (click)="creating.set(true)"
          >
            New programme…
          </button>
        } @else {
          <div class="panel" data-testid="ri-programmes-create">
            <h3>New programme</h3>
            <label class="col">
              Name
              <input
                class="input"
                maxlength="300"
                [ngModel]="newName()"
                (ngModelChange)="newName.set($event)"
                data-testid="ri-programmes-create-name"
              />
            </label>
            <label class="col">
              Question
              <textarea
                rows="3"
                maxlength="4000"
                [ngModel]="newQuestion()"
                (ngModelChange)="newQuestion.set($event)"
                data-testid="ri-programmes-create-question"
              ></textarea>
            </label>
            <label class="col">
              Mandate id (optional)
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="newMandate()"
                (ngModelChange)="newMandate.set($event)"
              />
            </label>
            <h4>Watches</h4>
            <app-ri-watches-editor [(rows)]="newWatches" testId="ri-programmes-create-watches" />
            @if (createProblems().length) {
              <ul class="small tone-bad" role="alert">
                @for (x of createProblems(); track x) {
                  <li>{{ x }}</li>
                }
              </ul>
            }
            <div class="row">
              <button type="button" class="btn" (click)="creating.set(false)">Cancel</button>
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="!!createProblems().length"
                data-testid="ri-programmes-create-send"
                (click)="createConfirm.set(true)"
              >
                Create…
              </button>
            </div>
          </div>
        }
      }

      <h3>Built-in programmes</h3>
      <app-rs-panel-state
        [state]="definitionsState()"
        emptyText="No built-in programmes."
        (retry)="loadDefinitions()"
      />
      @if (definitionsState().data?.length) {
        <ul class="plain" data-testid="ri-programmes-definitions">
          @for (d of definitionsState().data!; track d.key) {
            <li class="panel">
              <strong>{{ d.name }}</strong> <code class="small">{{ d.key }}</code>
              <p class="small">{{ d.question }}</p>
              <p class="small muted">{{ d.description }}</p>
              @if (d.installedProgrammeId) {
                <a [routerLink]="[d.installedProgrammeId]"
                  >Installed as programme #{{ d.installedProgrammeId }}</a
                >
              } @else if (canMandate()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.data-testid]="'ri-programmes-install-' + d.key"
                  (click)="installing.set(d)"
                >
                  Install…
                </button>
              }
            </li>
          }
        </ul>
      }
    </section>

    <!-- ── Mandates ── -->
    <section class="panel" aria-labelledby="ri-programmes-mandates-h">
      <h2 id="ri-programmes-mandates-h">Mandates</h2>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="mStatus()"
            (ngModelChange)="mStatus.set($event); mPage.set(1); loadMandates()"
            data-testid="ri-programmes-mandate-status"
          >
            <option value="">All</option>
            @for (s of mandateStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          Programme id
          <input
            class="input"
            type="number"
            min="1"
            [ngModel]="mProgramme()"
            (ngModelChange)="mProgramme.set($event); mPage.set(1); loadMandates()"
          />
        </label>
      </div>
      <app-rs-panel-state
        [state]="mandatesState()"
        emptyText="No mandates yet."
        (retry)="loadMandates()"
      />
      @if (mandatesState().data?.data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-programmes-mandates">
            <caption class="sr-only">
              Research mandates
            </caption>
            <thead>
              <tr>
                <th scope="col">Mandate</th>
                <th scope="col">Level</th>
                <th scope="col">Status</th>
                <th scope="col">Issued by</th>
                <th scope="col">Budget</th>
                <th scope="col">Expires</th>
              </tr>
            </thead>
            <tbody>
              @for (m of mandatesState().data!.data; track m.id) {
                <tr [attr.data-testid]="'ri-programmes-mandate-' + m.id">
                  <th scope="row">
                    <a [routerLink]="['../mandates', m.id]">#{{ m.id }} {{ m.title }}</a>
                  </th>
                  <td>{{ m.level }}</td>
                  <td [class]="'tone-' + mTone(m.status)">{{ m.status }}</td>
                  <td class="small">
                    {{ m.issuedBy }}
                    <span class="pill">{{ m.issuedByAgent ? 'agent' : 'person' }}</span>
                  </td>
                  <td [class]="'tone-' + summary(m).tone">{{ summary(m).text }}</td>
                  <td>{{ m.expiresAtUtc | date: 'd MMM y' : 'UTC' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="mPage() <= 1"
            (click)="mPage.set(mPage() - 1); loadMandates()"
          >
            Previous
          </button>
          <span class="small"
            >Page {{ mPage() }} of {{ pages(mandatesState().data!.pager.totalItemCount) }}</span
          >
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="mPage() >= pages(mandatesState().data!.pager.totalItemCount)"
            (click)="mPage.set(mPage() + 1); loadMandates()"
          >
            Next
          </button>
        </div>
      }

      @if (canMandate()) {
        @if (!issuing()) {
          <button
            type="button"
            class="btn"
            data-testid="ri-programmes-issue-open"
            (click)="openIssue()"
          >
            Issue a mandate…
          </button>
        } @else {
          <div class="panel" data-testid="ri-programmes-issue">
            <h3>Issue a mandate</h3>
            <p class="muted small">
              Optional: the Director issues mandates itself within the policy.
            </p>
            <app-ri-mandate-form
              [initial]="issueInitial()!"
              [maxLevel]="policy()?.effective?.maxLevel ?? 'L0'"
              [toolOptions]="toolOptions()"
              testId="ri-programmes-issue-form"
              legend="New mandate"
              (specChange)="issueSpec.set($event)"
            />
            @if (issueProblems().length) {
              <ul class="small tone-bad" role="alert" data-testid="ri-programmes-issue-problems">
                @for (x of issueProblems(); track x) {
                  <li>{{ x }}</li>
                }
              </ul>
            }
            <app-typed-confirm word="ISSUE" [(typed)]="issueTyped" />
            <div class="row">
              <button type="button" class="btn" (click)="issuing.set(false)">Cancel</button>
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="!canIssue()"
                data-testid="ri-programmes-issue-send"
                (click)="issueConfirm.set(true)"
              >
                Issue…
              </button>
            </div>
          </div>
        }
      }
    </section>

    <app-confirm-dialog
      [open]="issueConfirm()"
      title="Issue the mandate"
      [message]="issueMessage()"
      confirmLabel="Issue"
      [loading]="busy()"
      (confirm)="sendIssue()"
      (cancelled)="issueConfirm.set(false)"
    />
    <app-confirm-dialog
      [open]="createConfirm()"
      title="Create the programme"
      [message]="
        '“' + newName().trim() + '” — the Director starts working on it within the policy.'
      "
      confirmLabel="Create"
      [loading]="busy()"
      (confirm)="sendCreate()"
      (cancelled)="createConfirm.set(false)"
    />
    <app-confirm-dialog
      [open]="!!installing()"
      [title]="'Install ' + (installing()?.name ?? '')"
      [message]="installing() ? installing()!.question : ''"
      confirmLabel="Install"
      [loading]="busy()"
      (confirm)="sendInstall()"
      (cancelled)="installing.set(null)"
    />

    <app-rs-reason-dialog
      [open]="policyDialog()"
      title="Change the standing research policy"
      [message]="policyMessage()"
      confirmLabel="Change policy"
      tone="danger"
      [max]="1000"
      [problems]="policyTypedProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="sendPolicy($event)"
      (cancelled)="closePolicyDialog()"
    >
      <ul class="plain small">
        @for (c of diff().changes; track c.label) {
          <li>
            {{ c.label }}: {{ c.before }} → <strong>{{ c.after }}</strong>
          </li>
        }
      </ul>
      <app-typed-confirm word="CHANGE POLICY" [(typed)]="policyTyped" />
    </app-rs-reason-dialog>
  `,
})
export class RiProgrammesPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly levelLabel = levelLabel;
  readonly fields = POLICY_FIELDS;
  readonly levels = AUTONOMY_LEVELS;
  readonly programmeStatuses = PROGRAMME_STATUSES;
  readonly mandateStatuses = MANDATE_STATUSES;

  readonly canMandate = computed(() => this.auth.hasPermission('intel.mandate'));
  readonly loading = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);

  // autonomy
  readonly identitiesState = signal<PanelState<ResearchIdentity[]>>(IDLE);
  readonly autonomyState = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);

  // policy
  readonly policyState = signal<PanelState<ResearchPolicy>>(IDLE);
  readonly policy = computed(() => this.policyState().data);
  readonly draft = signal<PolicyDraft | null>(null);
  readonly diff = computed(() => {
    const p = this.policy();
    const d = this.draft();
    return p && d ? policyDiff(p, d) : { body: {}, changes: [], problems: [] };
  });
  readonly policyDialog = signal(false);
  readonly policyTyped = signal('');
  readonly policyTypedProblems = computed(() =>
    typedMatches(this.policyTyped(), 'CHANGE POLICY') ? [] : ['Type CHANGE POLICY to confirm.'],
  );
  readonly policyMessage = computed(
    () =>
      `Applies from the next agent step; every mandate stays inside the new policy (policy v${this.policy()?.policyVersion ?? '?'} → next).`,
  );

  // programmes
  readonly programmesState = signal<PanelState<PagedData<ResearchProgramme>>>(IDLE);
  readonly progStatus = signal('');
  readonly progPage = signal(1);
  readonly creating = signal(false);
  readonly newName = signal('');
  readonly newQuestion = signal('');
  readonly newMandate = signal<number | string | null>(null);
  readonly createConfirm = signal(false);
  readonly newWatches = signal<WatchRow[]>([]);
  readonly hours = Array.from({ length: 24 }, (_, h) => h);
  readonly newMandateId = computed(() => {
    const v = Number(this.newMandate());
    return Number.isInteger(v) && v > 0 ? v : null;
  });
  readonly createProblems = computed(() => {
    const p: string[] = [];
    const n = this.newName().trim();
    const q = this.newQuestion().trim();
    if (!n) p.push('Give the programme a name.');
    if (n.length > 300) p.push('The name is longer than 300 characters.');
    if (!q) p.push('Give the programme its question.');
    if (q.length > 4000) p.push('The question is longer than 4000 characters.');
    const raw = this.newMandate();
    if (raw !== null && raw !== '' && this.newMandateId() === null)
      p.push('The mandate id must be a positive whole number.');
    return [...p, ...watchProblems(this.newWatches())];
  });
  readonly definitionsState = signal<PanelState<ResearchProgrammeDefinition[]>>(IDLE);
  readonly installing = signal<ResearchProgrammeDefinition | null>(null);

  // mandates
  readonly mandatesState = signal<PanelState<PagedData<ResearchMandate>>>(IDLE);
  readonly mStatus = signal('');
  readonly mProgramme = signal<number | string | null>(null);
  readonly mPage = signal(1);
  readonly issuing = signal(false);
  readonly issueInitial = signal<MandateSpec | null>(null);
  readonly issueSpec = signal<MandateSpec | null>(null);
  readonly issueTyped = signal('');
  readonly issueConfirm = signal(false);
  readonly toolOptions = signal<string[]>([]);
  readonly issueProblems = computed(() => {
    const s = this.issueSpec();
    if (!s) return [];
    const p = policyProblems(s, this.policy()?.effective ?? null);
    if (
      !allowedLevels(this.policy()?.effective?.maxLevel ?? 'L0').includes(s.level) &&
      !p.some((x) => x.includes('Level'))
    )
      p.push(`Level ${s.level} is above the policy's maximum.`);
    return p;
  });
  readonly canIssue = computed(
    () =>
      !!this.issueSpec() &&
      !this.issueProblems().length &&
      typedMatches(this.issueTyped(), 'ISSUE') &&
      !this.busy(),
  );
  readonly issueMessage = computed(() => {
    const s = this.issueSpec();
    return s ? `${specSummary(s)} The Director's scheduler may start runs under it at once.` : '';
  });

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('programmes').subscribe(() => this.quietReload());
      const sub2 = this.activity.changes('mandates').subscribe(() => this.quietReload());
      this.destroyRef.onDestroy(() => {
        sub.unsubscribe();
        sub2.unsubscribe();
      });
    }
  }

  private quietReload(): void {
    if (this.draft() || this.issuing() || this.creating() || this.policyDialog() || this.busy())
      return;
    this.loadAll();
  }

  loadAll(): void {
    this.loadPolicy();
    this.loadIdentities();
    this.loadAutonomy();
    this.loadProgrammes();
    this.loadDefinitions();
    this.loadMandates();
    if (this.auth.hasPermission('intel.admin'))
      this.api.adminStatus().subscribe({
        next: (r) =>
          this.toolOptions.set(r.status && r.data ? r.data.tools.map((t) => t.name) : []),
        error: () => this.toolOptions.set([]),
      });
  }

  loadPolicy(): void {
    this.loading.set(true);
    if (!this.policy()) this.policyState.set(LOADING);
    this.api.policy().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.policyState.set(envelopeState(r, 'The policy could not be read.'));
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.policyState.set(failureState(e, 'The policy could not be read.'));
      },
    });
  }

  loadIdentities(): void {
    this.identitiesState.set(LOADING);
    this.api.identities().subscribe({
      next: (r) =>
        this.identitiesState.set(envelopeState(r, 'The agent identities could not be read.')),
      error: (e: unknown) =>
        this.identitiesState.set(failureState(e, 'The agent identities could not be read.')),
    });
  }

  loadAutonomy(): void {
    this.autonomyState.set(LOADING);
    this.api.autonomyChanges(100).subscribe({
      next: (r) =>
        this.autonomyState.set(envelopeState(r, 'The autonomy history could not be read.')),
      error: (e: unknown) =>
        this.autonomyState.set(failureState(e, 'The autonomy history could not be read.')),
    });
  }

  loadProgrammes(): void {
    this.programmesState.set(LOADING);
    this.api
      .programmes({
        status: this.progStatus() || null,
        currentPage: this.progPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.programmesState.set(
            envelopeState(r, 'The programmes could not be read.', pagedEmpty),
          ),
        error: (e: unknown) =>
          this.programmesState.set(failureState(e, 'The programmes could not be read.')),
      });
  }

  loadDefinitions(): void {
    this.definitionsState.set(LOADING);
    this.agents.programmeDefinitions().subscribe({
      next: (r) =>
        this.definitionsState.set(envelopeState(r, 'The built-in programmes could not be read.')),
      error: (e: unknown) =>
        this.definitionsState.set(failureState(e, 'The built-in programmes could not be read.')),
    });
  }

  loadMandates(): void {
    const prog = Number(this.mProgramme());
    this.mandatesState.set(LOADING);
    this.api
      .mandates({
        status: this.mStatus() || null,
        programmeId: Number.isInteger(prog) && prog > 0 ? prog : null,
        currentPage: this.mPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.mandatesState.set(envelopeState(r, 'The mandates could not be read.', pagedEmpty)),
        error: (e: unknown) =>
          this.mandatesState.set(failureState(e, 'The mandates could not be read.')),
      });
  }

  // ── policy edit ──

  editPolicy(): void {
    const p = this.policy();
    if (p) this.draft.set(draftFromPolicy(p));
  }

  patchDraft(p: Partial<PolicyDraft>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  patchNumber(key: (typeof POLICY_FIELDS)[number]['key'], v: unknown): void {
    const d = this.draft();
    if (!d) return;
    const n = v === '' || v === null || v === undefined ? NaN : Number(v);
    this.draft.set({ ...d, numbers: { ...d.numbers, [key]: n } });
  }

  openPolicyDialog(): void {
    this.dialogError.set(null);
    this.policyTyped.set('');
    this.policyDialog.set(true);
  }

  closePolicyDialog(): void {
    if (!this.busy()) this.policyDialog.set(false);
  }

  sendPolicy(reason: string): void {
    const p = this.policy();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api.updatePolicy({ ...this.diff().body, expectedVersion: p.version, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.policyDialog.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          const msg = r.message ?? 'The change was refused.';
          if (isVersionConflict(r.responseCode, msg)) {
            this.policyDialog.set(false);
            this.draft.set(null);
            this.notice.set({
              tone: 'warn',
              text: `The policy changed since this page loaded (${msg}). It was reloaded — check it and try again.`,
            });
            this.loadPolicy();
            return;
          }
          this.dialogError.set(msg);
          return;
        }
        this.policyDialog.set(false);
        this.draft.set(null);
        if (r.data) this.policyState.set({ status: 'ready', data: r.data, message: null });
        this.notice.set({
          tone: 'ok',
          text: r.message && r.message !== 'Successful' ? r.message : 'Policy changed.',
        });
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e).message);
      },
    });
  }

  // ── programmes ──

  sendCreate(): void {
    this.busy.set(true);
    this.api
      .createProgramme({
        name: this.newName().trim(),
        question: this.newQuestion().trim(),
        mandateId: this.newMandateId(),
        watches: watchesOf(this.newWatches()),
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.createConfirm.set(false);
          if (this.written(r, r.data ? `Programme #${r.data.id} created.` : 'Programme created.')) {
            this.creating.set(false);
            this.newName.set('');
            this.newQuestion.set('');
            this.newMandate.set(null);
            this.newWatches.set([]);
            this.loadProgrammes();
          }
        },
        error: (e: unknown) => this.failed(e, () => this.createConfirm.set(false)),
      });
  }

  sendInstall(): void {
    const d = this.installing();
    if (!d) return;
    this.busy.set(true);
    this.agents.installProgramme(d.key).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.installing.set(null);
        if (this.written(r, r.data ? `Installed as programme #${r.data.id}.` : 'Installed.')) {
          this.loadProgrammes();
          this.loadDefinitions();
        }
      },
      error: (e: unknown) => this.failed(e, () => this.installing.set(null)),
    });
  }

  // ── mandates ──

  openIssue(): void {
    const spec = defaultSpec(this.policy()?.effective ?? null);
    this.issueInitial.set(spec);
    this.issueSpec.set(spec);
    this.issueTyped.set('');
    this.issuing.set(true);
  }

  sendIssue(): void {
    const spec = this.issueSpec();
    if (!spec) return;
    this.busy.set(true);
    this.api.issueMandate({ spec }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.issueConfirm.set(false);
        if (this.written(r, r.data ? `Mandate #${r.data.id} issued.` : 'Mandate issued.')) {
          this.issuing.set(false);
          this.loadMandates();
        }
      },
      error: (e: unknown) => this.failed(e, () => this.issueConfirm.set(false)),
    });
  }

  /** Shows the answer of a write; true when it was applied. */
  private written(r: ResponseData<unknown>, okText: string): boolean {
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return false;
    }
    if (!r.status) {
      this.notice.set({ tone: 'bad', text: r.message ?? 'The change was refused.' });
      return false;
    }
    this.notice.set({
      tone: 'ok',
      text: r.message && r.message !== 'Successful' ? r.message : okText,
    });
    return true;
  }

  private failed(e: unknown, close: () => void): void {
    this.busy.set(false);
    close();
    this.notice.set({ tone: 'bad', text: writeFailure(e).message });
  }

  // ── view helpers ──

  stored(p: ResearchPolicy, key: string): number | null {
    const v = (p as unknown as Record<string, unknown>)[key];
    return typeof v === 'number' ? v : null;
  }
  /** The platform-bounded value; settings the platform does not bound (briefing, RI-7 caps) are effective as stored. */
  effective(p: ResearchPolicy, key: string): number | null {
    const e = p.effective as unknown as Record<string, unknown>;
    if (!(key in e)) return this.stored(p, key);
    const v = e[key];
    return typeof v === 'number' ? v : null;
  }
  hour(h: number | null | undefined): string {
    return h === null || h === undefined ? '—' : `${String(h).padStart(2, '0')}:00`;
  }
  stateLines(p: ResearchProgramme): string[] {
    return programmeState(p);
  }
  fmt(v: number | null): string {
    return v === null ? '—' : v < 1 && v > 0 ? String(v) : compactNumber(v);
  }
  pages(total: number): number {
    return Math.max(1, Math.ceil(total / PAGE));
  }
  pTone(s: string): string {
    return programmeTone(s);
  }
  mTone(s: string): string {
    return mandateTone(s);
  }
  summary(m: ResearchMandate): { text: string; tone: string } {
    return budgetSummary(m);
  }
}
