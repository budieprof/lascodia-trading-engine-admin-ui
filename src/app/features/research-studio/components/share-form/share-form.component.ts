import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { IamApiService } from '@features/iam/iam-api.service';
import type { IamMember, IamTeam } from '@features/iam/iam.types';

import { GOVERNANCE_STYLES } from '../governance-styles';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { RIGHT_TEXT, rightRefusal, shareFormProblems } from '../../model/governance';
import { writeFailure } from '../../model/panel-state';
import type { ResearchStudyRevisionSummary, ResearchStudyRun } from '../../research-studio.types';
import {
  SHARE_RIGHTS,
  type EffectiveDataUsePolicy,
  type SharePrincipal,
  type ShareRight,
  type ShareScope,
} from '../../types/governance.types';

let nextId = 0;

/**
 * Grants a read-only share of a private study (owner only, `studio.share`): to an active member or a team of the
 * organisation, of the whole study, one revision or one run, with the data rights the organisation's policy allows
 * (each right explained; a forbidden right is disabled with the policy's reason — dataset rules may still refuse one,
 * and the engine says so). Sharing the same principal again CHANGES that share (narrowing revokes the dropped rights).
 * Members and teams come from the organisation's IAM lists when the person may read them (`iam.members.read`);
 * otherwise the id is typed (there is no Studio member-search endpoint).
 */
@Component({
  selector: 'app-rs-share-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <form
      class="share"
      (ngSubmit)="submit()"
      [attr.aria-labelledby]="titleId"
      data-testid="rs-share-form"
    >
      <h4 [id]="titleId">Share read-only</h4>
      <div class="row">
        <label class="col">
          Share with
          <select
            class="input"
            name="ptype"
            [ngModel]="principalType()"
            (ngModelChange)="setPrincipalType($event)"
            data-testid="rs-share-ptype"
          >
            <option value="User">A member</option>
            <option value="Team">A team</option>
          </select>
        </label>
        @if (directory()) {
          <label class="col grow">
            {{ principalType() === 'User' ? 'Member' : 'Team' }}
            <select
              class="input"
              name="pid"
              [ngModel]="principalId()"
              (ngModelChange)="principalId.set(+$event || null)"
              data-testid="rs-share-principal"
            >
              <option [ngValue]="null">Choose…</option>
              @if (principalType() === 'User') {
                @for (m of activeMembers(); track m.userId) {
                  <option [ngValue]="m.userId">
                    {{ m.displayName || m.username }}{{ m.email ? ' — ' + m.email : '' }} (#{{
                      m.userId
                    }})
                  </option>
                }
              } @else {
                @for (t of teams(); track t.id) {
                  <option [ngValue]="t.id">
                    {{ t.name
                    }}{{
                      t.memberCount !== null && t.memberCount !== undefined
                        ? ' (' + t.memberCount + ' members)'
                        : ''
                    }}
                    (#{{ t.id }})
                  </option>
                }
              }
            </select>
          </label>
        } @else {
          <label class="col">
            {{ principalType() === 'User' ? 'Member (admin user) id' : 'Team id' }}
            <input
              class="input"
              type="number"
              min="1"
              name="pid"
              [ngModel]="principalId()"
              (ngModelChange)="principalId.set(+$event || null)"
              data-testid="rs-share-principal"
            />
          </label>
          <p class="muted small grow">{{ directoryNote() }}</p>
        }
      </div>
      <div class="row">
        <label class="col">
          Covers
          <select
            class="input"
            name="scope"
            [ngModel]="scope()"
            (ngModelChange)="setScope($event)"
            data-testid="rs-share-scope"
          >
            <option value="Study">The whole study (every revision and run, now and later)</option>
            <option value="Revision" [disabled]="!revisions().length">
              One revision and its runs
            </option>
            <option value="Run" [disabled]="!runs().length">One run</option>
          </select>
        </label>
        @if (scope() === 'Revision') {
          <label class="col">
            Revision
            <select
              class="input"
              name="subj"
              [ngModel]="subjectId()"
              (ngModelChange)="subjectId.set(+$event || null)"
              data-testid="rs-share-subject"
            >
              <option [ngValue]="null">Choose…</option>
              @for (r of revisions(); track r.id) {
                <option [ngValue]="r.id">
                  Revision {{ r.revisionNumber }}{{ r.note ? ' — ' + r.note : '' }}
                </option>
              }
            </select>
          </label>
        }
        @if (scope() === 'Run') {
          <label class="col">
            Run
            <select
              class="input"
              name="subj"
              [ngModel]="subjectId()"
              (ngModelChange)="subjectId.set(+$event || null)"
              data-testid="rs-share-subject"
            >
              <option [ngValue]="null">Choose…</option>
              @for (r of runs(); track r.id) {
                <option [ngValue]="r.id">
                  Run #{{ r.id }} · revision {{ r.revisionNumber }} · {{ r.status }}
                </option>
              }
            </select>
          </label>
        }
        <label class="col">
          Expires (optional, within a year)
          <input
            class="input"
            type="date"
            name="exp"
            [ngModel]="expires()"
            (ngModelChange)="expires.set($event)"
            data-testid="rs-share-expires"
          />
        </label>
      </div>
      <fieldset>
        <legend>
          Rights beyond the summary (metrics, fold tables, negative results, dependency list —
          always included)
        </legend>
        @for (r of rightsList; track r) {
          @let why = refusal(r);
          <label class="check" [class.check--off]="!!why">
            <input
              type="checkbox"
              [name]="'right-' + r"
              [disabled]="!!why"
              [ngModel]="rights().includes(r)"
              (ngModelChange)="toggleRight(r, $event)"
              [attr.data-testid]="'rs-share-right-' + r"
              [attr.aria-describedby]="why ? titleId + '-why-' + r : null"
            />
            <span>
              {{ rightText[r] }}
              @if (why) {
                <span class="muted small" [id]="titleId + '-why-' + r">
                  — not available: {{ why }}</span
                >
              }
            </span>
          </label>
        }
      </fieldset>
      <label class="col">
        Note (optional)
        <input
          class="input"
          name="note"
          maxlength="1000"
          [ngModel]="note()"
          (ngModelChange)="note.set($event)"
        />
      </label>
      @for (p of problems(); track p) {
        @if (touched()) {
          <p class="err">{{ p }}</p>
        }
      }
      @if (error()) {
        <p class="err" role="alert" data-testid="rs-share-error">{{ error() }}</p>
      }
      @if (done()) {
        <p class="ok" role="status">{{ done() }}</p>
      }
      <div class="row">
        <button
          type="submit"
          class="btn btn-primary"
          [disabled]="busy()"
          data-testid="rs-share-submit"
        >
          {{ busy() ? 'Sharing…' : 'Share' }}
        </button>
      </div>
      <p class="muted small">
        Recipients never write, run, fork, release, export beyond their rights or share it on.
        Revoking stops their reads at once in every engine process.
      </p>
    </form>
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      .share {
        border-top: 1px solid var(--border);
        padding-top: 0.75rem;
        margin-top: 0.75rem;
      }
    `,
  ],
})
export class ShareFormComponent implements OnInit {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly iam = inject(IamApiService);
  private readonly auth = inject(AuthService);

  readonly studyId = input.required<number>();
  readonly policy = input<EffectiveDataUsePolicy | null>(null);
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly shared = output<number>();

  protected readonly titleId = `rs-share-form-${nextId++}`;
  readonly rightsList = SHARE_RIGHTS;
  readonly rightText = RIGHT_TEXT;

  readonly principalType = signal<SharePrincipal>('User');
  readonly principalId = signal<number | null>(null);
  readonly scope = signal<ShareScope>('Study');
  readonly subjectId = signal<number | null>(null);
  readonly expires = signal('');
  readonly rights = signal<ShareRight[]>([]);
  readonly note = signal('');
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal<string | null>(null);

  readonly members = signal<IamMember[] | null>(null);
  readonly teams = signal<IamTeam[]>([]);
  readonly directoryError = signal<string | null>(null);
  readonly directory = computed(() => this.members() !== null);
  readonly activeMembers = computed(() =>
    (this.members() ?? []).filter((m) => m.status === 'Active'),
  );
  readonly directoryNote = computed(
    () =>
      this.directoryError() ??
      'The member and team lists need iam.members.read; type the id instead (the engine checks the person is an active member holding studio.read).',
  );

  readonly expiresUtc = computed(() => (this.expires() ? `${this.expires()}T23:59:59Z` : null));
  readonly problems = computed(() =>
    shareFormProblems({
      principalId: this.principalId(),
      scope: this.scope(),
      subjectId: this.subjectId(),
      expiresAtUtc: this.expiresUtc(),
      note: this.note(),
    }),
  );

  ngOnInit(): void {
    if (!this.auth.hasPermission('iam.members.read')) return;
    this.iam.members().subscribe({
      next: (m) => this.members.set(m),
      error: () =>
        this.directoryError.set('The member list could not be read; type the id instead.'),
    });
    this.iam.teams().subscribe({ next: (t) => this.teams.set(t), error: () => this.teams.set([]) });
  }

  refusal(r: ShareRight): string | null {
    return rightRefusal(this.policy(), r);
  }

  setPrincipalType(t: SharePrincipal): void {
    this.principalType.set(t);
    this.principalId.set(null);
  }

  setScope(s: ShareScope): void {
    this.scope.set(s);
    this.subjectId.set(null);
  }

  toggleRight(r: ShareRight, on: boolean): void {
    this.rights.update((xs) => (on ? [...new Set([...xs, r])] : xs.filter((x) => x !== r)));
  }

  submit(): void {
    this.touched.set(true);
    this.done.set(null);
    this.error.set(null);
    if (this.problems().length || this.busy()) return;
    this.busy.set(true);
    const rights = this.rights().filter((r) => !this.refusal(r));
    this.gov
      .share(this.studyId(), {
        scope: this.scope(),
        subjectId: this.scope() === 'Study' ? null : this.subjectId(),
        principalType: this.principalType(),
        principalId: this.principalId()!,
        rights,
        expiresAtUtc: this.expiresUtc(),
        note: this.note().trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.status || !res.data) {
            this.error.set(res.message ?? 'The share was refused.');
            return;
          }
          this.done.set(res.message ?? `Shared (#${res.data}).`);
          this.touched.set(false);
          this.principalId.set(null);
          this.rights.set([]);
          this.note.set('');
          this.shared.emit(res.data);
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(writeFailure(e, 'The share was refused.').message);
        },
      });
  }
}
