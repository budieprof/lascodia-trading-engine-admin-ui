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
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { GOVERNANCE_STYLES } from '../../components/governance-styles';
import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../components/reason-dialog/reason-dialog.component';
import { QuarantineReviewComponent } from '../../components/quarantine-review/quarantine-review.component';
import { ResearchStudioApiService } from '../../research-studio-api.service';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import {
  CONSENT_WITHDRAWAL_WORD,
  DATASET_TIMEFRAMES,
  POLICY_FLAGS,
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
  ResearchDataPolicy,
  ResearchDatasetRight,
  ResearchQuarantine,
  SetDatasetRightRequest,
  StudyOwnerCandidate,
} from '../../types/governance.types';
import { StudioUtcPipe } from '../../components/studio-pipes';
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
 */
@Component({
  selector: 'app-governance-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    ConfirmDialogComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    QuarantineReviewComponent,
    OwnerPickerComponent,
  ],
  template: `
    <app-page-header
      title="Research governance"
      subtitle="Data-use consent, dataset rules and quarantine review for the organisation's Research Studio"
    >
      <a routerLink="/research-studio" class="btn">Studies</a>
    </app-page-header>
    <p class="note" role="status" data-testid="rs-gov-role">
      @if (isManager()) {
        You are a research manager (studio.manage): you can change the policy and dataset rules,
        review quarantines and name study owners.
      } @else {
        You can read the organisation's research governance. Changes need studio.manage (research
        manager).
      }
    </p>

    <!-- Data-use policy -->
    <section class="gv-card" aria-labelledby="rs-pol-title" data-testid="rs-gov-policy">
      <header class="gv-head">
        <h3 id="rs-pol-title">Research data-use policy</h3>
        @if (policy().data; as d) {
          <span class="muted small">
            {{
              d.policy.version === 0
                ? 'Never set — the defaults apply (everything allowed)'
                : 'Version ' +
                  d.policy.version +
                  ' · ' +
                  (d.policy.updatedBy ?? '') +
                  ' · ' +
                  (d.policy.updatedAtUtc | rsUtc: 'd MMM y, HH:mm')
            }}
          </span>
        }
      </header>
      <app-rs-panel-state [state]="policy()" (retry)="loadPolicy()" />
      @if (policy().data; as d) {
        @if (!d.policy.allowResearchUse) {
          <p class="note note--bad" role="alert">
            Research consent is withdrawn{{
              d.policy.consentWithdrawnAtUtc
                ? ' since ' + (d.policy.consentWithdrawnAtUtc | rsUtc: 'd MMM y')
                : ''
            }}: all research is quarantined and notebooks are stopped.
          </p>
        }
        <p class="small">
          {{ d.openQuarantines }} open quarantine(s). The platform's pooled-learning consent is
          separate: this policy governs the organisation's own research.
        </p>
        @if (d.policy.reason) {
          <p class="muted small">Last reason: {{ d.policy.reason }}</p>
        }
        <form (ngSubmit)="askPolicy()" aria-label="Data-use policy">
          @for (f of flags; track f.key) {
            <label class="check" [class.check--off]="!isManager()">
              <input
                type="checkbox"
                [name]="f.key"
                [disabled]="!isManager()"
                [ngModel]="draft()?.[f.key] ?? false"
                (ngModelChange)="setFlag(f.key, $event)"
                [attr.data-testid]="'rs-gov-flag-' + f.key"
              />
              <span
                ><strong>{{ f.label }}</strong> — {{ f.help }}</span
              >
            </label>
          }
          @if (isManager()) {
            <div class="row">
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="!policyDirty() || busy()"
                data-testid="rs-gov-policy-save"
              >
                Save policy…
              </button>
              <button type="button" class="btn" [disabled]="!policyDirty()" (click)="resetDraft()">
                Discard changes
              </button>
            </div>
          }
        </form>
        @if (policyMessage()) {
          <p class="ok" role="status">{{ policyMessage() }}</p>
        }
      }
    </section>

    <!-- Dataset rules -->
    <section class="gv-card" aria-labelledby="rs-rules-title" data-testid="rs-gov-rules">
      <header class="gv-head">
        <h3 id="rs-rules-title">Dataset rules</h3>
        @if (isManager()) {
          <button type="button" class="btn" (click)="newRule()" data-testid="rs-gov-rule-new">
            Add a rule…
          </button>
        }
      </header>
      <p class="muted small">
        Symbol × timeframe (<code>*</code> = any). The most specific rule applies (symbol and
        timeframe › symbol › timeframe › <code>*</code>). No rule = research allowed.
      </p>
      @if (policy().data; as d) {
        @if (!d.datasetRights.length) {
          <p class="muted" role="status" data-testid="rs-panel-empty">
            No dataset rules: every dataset may be used for research.
          </p>
        } @else {
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Dataset rules, most specific first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Timeframe</th>
                  <th scope="col">Research</th>
                  <th scope="col">Licensed</th>
                  <th scope="col">Row-level export</th>
                  <th scope="col">Licence / note</th>
                  <th scope="col">Updated</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (r of sortedRules(); track r.id) {
                  <tr [attr.data-testid]="'rs-gov-rule-' + r.id">
                    <td>{{ r.symbol }}</td>
                    <td>{{ r.timeframe }}</td>
                    <td>
                      <span class="badge" [class.badge--bad]="!r.allowResearch">{{
                        r.allowResearch ? 'allowed' : 'opted out'
                      }}</span>
                    </td>
                    <td>{{ r.licensed ? 'yes — inputs never leave' : 'no' }}</td>
                    <td>{{ r.allowRowLevelExport ? 'allowed' : 'forbidden' }}</td>
                    <td>
                      {{ r.licenseRef ?? '' }}
                      @if (r.note) {
                        <div class="muted small">{{ r.note }}</div>
                      }
                    </td>
                    <td>
                      {{ r.updatedBy }}
                      <div class="muted small">
                        {{ r.updatedAtUtc | rsUtc: 'd MMM y' }} · v{{ r.version }}
                      </div>
                    </td>
                    <td>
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
      }
      @if (ruleForm(); as f) {
        <form
          class="rform"
          (ngSubmit)="saveRule()"
          aria-label="Dataset rule"
          data-testid="rs-gov-rule-form"
        >
          <h4>{{ editingRule() ? 'Change rule #' + editingRule()!.id : 'New rule' }}</h4>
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
            <label class="col grow"
              >Licence reference<input
                class="input"
                name="lic"
                maxlength="200"
                [ngModel]="f.licenseRef"
                (ngModelChange)="patchRule({ licenseRef: $event })"
            /></label>
          </div>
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
          @for (p of ruleProblems(); track p) {
            <p class="err">{{ p }}</p>
          }
          @if (ruleError()) {
            <p class="err" role="alert">{{ ruleError() }}</p>
          }
          <div class="row">
            <button
              type="submit"
              class="btn btn-primary"
              [disabled]="busy() || ruleProblems().length > 0"
              data-testid="rs-gov-rule-save"
            >
              Save rule
            </button>
            <button type="button" class="btn" (click)="ruleForm.set(null)">Cancel</button>
          </div>
        </form>
      }
    </section>

    <!-- Quarantine review -->
    <section class="gv-card" aria-labelledby="rs-qq-title" data-testid="rs-gov-quarantines">
      <header class="gv-head">
        <h3 id="rs-qq-title">Quarantine review</h3>
        <label class="check small"
          ><input
            type="checkbox"
            [ngModel]="openOnly()"
            (ngModelChange)="openOnly.set($event); loadQuarantines()"
            data-testid="rs-gov-open-only"
          />
          Open only</label
        >
      </header>
      <p class="muted small">
        {{
          isManager()
            ? 'Every quarantine of the organisation.'
            : 'Quarantines of the studies you can read.'
        }}
        Clearing is refused while the cause still holds (consent still withdrawn, the dataset still
        opted out); withdrawn releases stay withdrawn.
      </p>
      <app-rs-panel-state
        [state]="quarantines()"
        [emptyText]="openOnly() ? 'No open quarantines.' : 'Nothing was ever quarantined.'"
        (retry)="loadQuarantines()"
      />
      @if (quarantines().data?.length) {
        <app-rs-quarantine-review
          [rows]="quarantines().data!"
          [isManager]="isManager()"
          (reviewed)="loadQuarantines(); loadPolicy()"
        />
      }
    </section>

    <!-- Research manager: every study -->
    @if (isManager()) {
      <section class="gv-card" aria-labelledby="rs-ms-title" data-testid="rs-gov-studies">
        <header class="gv-head">
          <h3 id="rs-ms-title">Every study (research manager)</h3>
          <button type="button" class="btn btn-sm" (click)="loadStudies()">Refresh</button>
        </header>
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
            include archived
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
          <div class="tbl-wrap">
            <table class="tbl">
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
                  <th scope="col">Runs</th>
                  <th scope="col">Updated</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (s of studies().data!; track s.id) {
                  <tr [attr.data-testid]="'rs-gov-study-' + s.id">
                    <td>
                      <a [routerLink]="['/research-studio', s.id]">{{ s.name }}</a>
                      @if (s.isArchived) {
                        <span class="badge">archived</span>
                      }
                    </td>
                    <td>{{ s.symbol ?? '—' }} {{ s.timeframe ?? '' }}</td>
                    <td>
                      <span
                        class="badge"
                        [class.badge--warn]="s.visibility === 'Private'"
                        [title]="visText(s.visibility)"
                        >{{ s.visibility ?? 'Organisation' }}</span
                      >
                    </td>
                    <td [attr.data-testid]="'rs-gov-owner-' + s.id">
                      {{ personText(s.ownerDisplayName, s.ownerAdminUserId, 'none') }}
                    </td>
                    <td>
                      @if (qBadge(s); as q) {
                        <span
                          class="badge"
                          [class.badge--bad]="q.tone === 'bad'"
                          [class.badge--warn]="q.tone === 'warn'"
                          [title]="q.title"
                          [attr.data-testid]="'rs-gov-study-quarantine-' + s.id"
                          >{{ q.text }}<span class="sr-only"> — {{ q.title }}</span></span
                        >
                      } @else {
                        <span class="muted">clear</span>
                      }
                    </td>
                    <td>{{ s.runCount }}</td>
                    <td>{{ s.updatedAtUtc | rsUtc: 'd MMM y' }}</td>
                    <td>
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
          <nav class="row" aria-label="Pages of studies" data-testid="rs-gov-pager">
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
            <span class="small" role="status" aria-live="polite" data-testid="rs-gov-page-text">{{
              studiesWindowText()
            }}</span>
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
            <label class="col">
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
          </nav>
        }
        @if (claimMessage()) {
          <p class="ok" role="status">{{ claimMessage() }}</p>
        }
      </section>
    }

    <!-- Dialogs -->
    <app-rs-reason-dialog
      [open]="policyConfirm()"
      title="Change the research data-use policy"
      [message]="policyMessageText()"
      confirmLabel="Save policy"
      [tone]="change().narrowed.length ? 'danger' : 'primary'"
      [problems]="consentProblems()"
      [busy]="busy()"
      [error]="policyError()"
      (confirmed)="savePolicy($event)"
      (cancelled)="policyConfirm.set(false)"
    >
      @if (change().withdrawsConsent) {
        <label class="col"
          >Type {{ withdrawWord }} to withdraw research consent
          <input
            class="input"
            [ngModel]="typedWord()"
            (ngModelChange)="typedWord.set($event)"
            autocomplete="off"
            data-testid="rs-gov-withdraw-word"
          />
        </label>
      }
    </app-rs-reason-dialog>

    <app-confirm-dialog
      [open]="!!ruleConfirm()"
      title="Save this dataset rule?"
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
      message="The next most specific rule (or the defaults) applies to this data from now on."
      confirmLabel="Remove rule"
      confirmVariant="destructive"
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
      .rform {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 0.75rem;
        margin-top: 0.75rem;
      }
      .rform h4 {
        margin: 0 0 0.5rem;
      }
    `,
  ],
})
export class GovernancePageComponent implements OnInit {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly studio = inject(ResearchStudioApiService);
  private readonly auth = inject(AuthService);

  readonly flags = POLICY_FLAGS;
  readonly timeframes = DATASET_TIMEFRAMES;
  readonly withdrawWord = CONSENT_WITHDRAWAL_WORD;
  readonly visText = visibilityText;
  readonly qBadge = quarantineBadge;

  readonly isManager = computed(() => this.auth.hasPermission('studio.manage'));
  readonly policy = signal<PanelState<ResearchDataPolicy>>(LOADING);
  readonly quarantines = signal<PanelState<ResearchQuarantine[]>>(LOADING);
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
  readonly typedWord = signal('');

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
  readonly consentProblems = computed(() =>
    this.change().withdrawsConsent && this.typedWord().trim() !== CONSENT_WITHDRAWAL_WORD
      ? [`Type ${CONSENT_WITHDRAWAL_WORD} to confirm the withdrawal.`]
      : [],
  );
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

  loadPolicy(): void {
    this.policy.set(LOADING);
    this.gov.dataPolicy().subscribe({
      next: (r) => {
        this.policy.set(envelopeState(r, 'The data-use policy could not be loaded.', () => false));
        this.resetDraft();
      },
      error: (e: unknown) =>
        this.policy.set(failureState(e, 'The data-use policy could not be loaded.')),
    });
  }

  loadQuarantines(): void {
    this.quarantines.set(LOADING);
    this.gov.quarantines({ openOnly: this.openOnly() }).subscribe({
      next: (r) => this.quarantines.set(envelopeState(r, 'The quarantines could not be loaded.')),
      error: (e: unknown) =>
        this.quarantines.set(failureState(e, 'The quarantines could not be loaded.')),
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
    this.typedWord.set('');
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
    this.ruleForm.update((f) => (f ? { ...f, ...p } : f));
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
