import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Subject, type Subscription, debounceTime } from 'rxjs';

import { GOVERNANCE_STYLES } from '../governance-styles';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { RIGHT_TEXT, candidateRightRefusal, shareFormProblems } from '../../model/governance';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import type { ResearchStudyRevisionSummary, ResearchStudyRun } from '../../research-studio.types';
import {
  SHARE_RIGHTS,
  type EffectiveDataUsePolicy,
  type ShareCandidate,
  type ShareCandidates,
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
 * Who may receive it comes from the engine (`GET studies/{id}/share-candidates`, W11c): active members holding studio.read
 * (never the owner) or teams with member counts, each with any existing share and its rights; the same answer says
 * whether the study can be shared at all and which rights may be granted (`grantableRights` / `withheldRights`).
 */
@Component({
  selector: 'app-rs-share-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PanelStateComponent],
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
        <label class="col grow">
          Search {{ principalType() === 'User' ? 'members' : 'teams' }}
          <input
            class="input"
            type="search"
            name="q"
            maxlength="100"
            autocomplete="off"
            [ngModel]="search()"
            (ngModelChange)="onSearch($event)"
            [placeholder]="principalType() === 'User' ? 'name or username' : 'team name'"
            data-testid="rs-share-search"
          />
        </label>
      </div>
      @if (candidates().status !== 'ready') {
        <app-rs-panel-state
          [state]="candidates()"
          [emptyText]="
            search().trim()
              ? 'No ' +
                (principalType() === 'User' ? 'member' : 'team') +
                ' matches “' +
                search().trim() +
                '”.'
              : principalType() === 'User'
                ? 'No other active member holds studio.read.'
                : 'The organisation has no team.'
          "
          loadingText="Finding who you can share with…"
          (retry)="loadCandidates()"
        />
      }
      @if (candidates().data; as c) {
        @if (!c.canShare) {
          <p class="err" role="alert" data-testid="rs-share-refused">
            This study cannot be shared: {{ c.refusal ?? 'the engine refused.' }}
          </p>
        } @else if (c.candidates.length) {
          <fieldset class="cands" data-testid="rs-share-candidates">
            <legend>
              {{ principalType() === 'User' ? 'Member' : 'Team' }} (active members holding
              studio.read; never you)
            </legend>
            @for (x of c.candidates; track x.principalType + x.principalId) {
              <label class="check" [attr.data-testid]="'rs-share-cand-' + x.principalId">
                <input
                  type="radio"
                  name="pid"
                  [value]="x.principalId"
                  [checked]="principalId() === x.principalId"
                  (change)="pick(x)"
                />
                <span>
                  {{ x.name }}
                  @if (x.username && x.username !== x.name) {
                    <span class="muted small">({{ x.username }})</span>
                  }
                  @if (x.members !== null) {
                    <span class="muted small"
                      >· {{ x.members }} member{{ x.members === 1 ? '' : 's' }}</span
                    >
                  }
                  @if (x.alreadyShared) {
                    <span class="badge"
                      >already shared{{
                        x.currentRights.length
                          ? ': ' + x.currentRights.join(', ')
                          : ' (summary only)'
                      }}</span
                    >
                  }
                </span>
              </label>
            }
          </fieldset>
          @if (chosen()?.alreadyShared) {
            <p class="muted small" role="status">
              Sharing again CHANGES the existing share: rights you untick are revoked.
            </p>
          }
        }
      }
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
          [disabled]="busy() || !canShare()"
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
export class ShareFormComponent implements OnInit, OnDestroy {
  private readonly gov = inject(StudioGovernanceApiService);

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

  readonly search = signal('');
  readonly candidates = signal<PanelState<ShareCandidates>>(LOADING);
  readonly chosen = computed<ShareCandidate | null>(
    () =>
      this.candidates().data?.candidates.find((c) => c.principalId === this.principalId()) ?? null,
  );
  readonly canShare = computed(() => this.candidates().data?.canShare === true);
  private readonly searches = new Subject<void>();
  private candidateSub: Subscription | null = null;
  private readonly searchSub = this.searches
    .pipe(debounceTime(300))
    .subscribe(() => this.loadCandidates());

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
    this.loadCandidates();
  }

  ngOnDestroy(): void {
    this.searchSub.unsubscribe();
    this.candidateSub?.unsubscribe();
  }

  loadCandidates(): void {
    this.candidateSub?.unsubscribe();
    this.candidates.set(LOADING);
    this.candidateSub = this.gov
      .shareCandidates(this.studyId(), {
        search: this.search(),
        kind: this.principalType() === 'User' ? 'user' : 'team',
        take: 20,
      })
      .subscribe({
        next: (r) =>
          this.candidates.set(
            envelopeState(
              r,
              'Who you can share with could not be read.',
              (d) => d.canShare && !d.candidates.length,
            ),
          ),
        error: (e: unknown) =>
          this.candidates.set(failureState(e, 'Who you can share with could not be read.')),
      });
  }

  onSearch(v: string): void {
    this.search.set(v);
    this.searches.next();
  }

  /** Picks a candidate; an existing share's rights are preselected (sharing again changes that share). */
  pick(c: ShareCandidate): void {
    this.principalId.set(c.principalId);
    if (c.alreadyShared)
      this.rights.set(SHARE_RIGHTS.filter((r) => c.currentRights.includes(r) && !this.refusal(r)));
  }

  refusal(r: ShareRight): string | null {
    return candidateRightRefusal(this.policy(), this.candidates().data, r);
  }

  setPrincipalType(t: SharePrincipal): void {
    this.principalType.set(t);
    this.principalId.set(null);
    this.loadCandidates();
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
    if (this.problems().length || this.busy() || !this.canShare()) return;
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
          this.loadCandidates();
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(writeFailure(e, 'The share was refused.').message);
        },
      });
  }
}
