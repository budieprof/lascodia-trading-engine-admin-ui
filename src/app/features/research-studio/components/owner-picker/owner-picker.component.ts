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
import { Subject, type Subscription, debounceTime } from 'rxjs';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type { StudyOwnerCandidate } from '../../types/governance.types';

let nextId = 0;

/** A candidate's name as shown: display name, else username, else the id. */
export function ownerCandidateName(c: StudyOwnerCandidate): string {
  return c.displayName?.trim() || c.username?.trim() || `user #${c.adminUserId}`;
}

/**
 * Review fix (naming a study owner needed a raw admin user id): a MEMBER PICKER on
 * `GET studies/{id}/owner-candidates?search=&take=` (studio.manage) — active members holding studio.edit in the study's
 * organisation. ARIA combobox + listbox (WAI-ARIA APG "list autocomplete"): typing searches the engine (debounced, the
 * previous request dropped), ArrowDown/ArrowUp/Home/End move through the options, Enter picks, Escape closes the list
 * (a second Escape clears the search). The current owner is marked and cannot be picked (naming them again changes
 * nothing).
 */
@Component({
  selector: 'app-rs-owner-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent],
  template: `
    <div class="picker" data-testid="rs-owner-picker">
      <label class="col" [attr.for]="inputId">New owner</label>
      <input
        [id]="inputId"
        class="input"
        type="text"
        role="combobox"
        autocomplete="off"
        maxlength="100"
        aria-autocomplete="list"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="activeOptionId()"
        [attr.aria-describedby]="hintId"
        placeholder="Search members by name or username"
        [value]="search()"
        (input)="onInput($any($event.target).value)"
        (focus)="open.set(true)"
        (keydown)="onKey($event)"
        data-testid="rs-owner-search"
      />
      <p class="muted small" [id]="hintId">
        Active members of the study's organisation holding studio.edit. Use the arrow keys and Enter
        to choose.
      </p>
      @if (candidates().status !== 'ready') {
        <app-rs-panel-state
          [state]="candidates()"
          [emptyText]="
            search().trim()
              ? 'No member holding studio.edit matches “' + search().trim() + '”.'
              : 'No active member holds studio.edit in this organisation.'
          "
          loadingText="Finding members…"
          (retry)="load()"
        />
      }
      @if (open() && options().length) {
        <ul
          class="listbox"
          role="listbox"
          [id]="listId"
          aria-label="Members who can own this study"
          data-testid="rs-owner-options"
        >
          @for (c of options(); track c.adminUserId; let i = $index) {
            <!-- APG combobox: options are reached with the combobox's arrow keys (aria-activedescendant), never focused -->
            <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
            <li
              role="option"
              [id]="optionId(i)"
              [class.active]="i === active()"
              [attr.aria-selected]="chosen()?.adminUserId === c.adminUserId"
              [attr.aria-disabled]="c.isCurrentOwner"
              [attr.data-testid]="'rs-owner-option-' + c.adminUserId"
              (mousedown)="$event.preventDefault()"
              (click)="pick(c)"
            >
              <span>{{ name(c) }}</span>
              @if (c.username && c.username !== c.displayName) {
                <span class="muted small"> ({{ c.username }})</span>
              }
              @if (c.isCurrentOwner) {
                <span class="badge">current owner</span>
              }
            </li>
          }
        </ul>
      }
      <p class="small" role="status" aria-live="polite" data-testid="rs-owner-chosen">
        @if (chosen(); as c) {
          Chosen: <strong>{{ name(c) }}</strong>
          @if (c.username && c.username !== c.displayName) {
            ({{ c.username }})
          }
        } @else if (refusedPick()) {
          {{ refusedPick() }}
        }
      </p>
    </div>
  `,
  styles: [
    `
      .picker {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      .listbox {
        list-style: none;
        margin: 0;
        padding: 0.25rem 0;
        max-height: 14rem;
        overflow: auto;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        background: var(--rk-surface, var(--bg-primary));
        font-size: 13px;
      }
      .listbox li {
        padding: 0.3rem 0.6rem;
        cursor: pointer;
        display: flex;
        gap: 0.4rem;
        align-items: baseline;
      }
      .listbox li:hover {
        background: var(--rk-surface-hover, var(--bg-secondary));
      }
      /* Neutral selection (never a state colour): a hover tint plus the focus ring. */
      .listbox li.active {
        background: var(--rk-surface-hover, var(--bg-secondary));
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .listbox li[aria-selected='true'] {
        font-weight: 600;
      }
      .listbox li[aria-disabled='true'] {
        cursor: not-allowed;
        opacity: 0.7;
      }
    `,
  ],
})
export class OwnerPickerComponent implements OnInit, OnDestroy {
  private readonly gov = inject(StudioGovernanceApiService);

  readonly studyId = input.required<number>();
  /** The chosen member (null until one is picked). */
  readonly picked = output<StudyOwnerCandidate | null>();

  private readonly uid = ++nextId;
  readonly inputId = `rs-owner-input-${this.uid}`;
  readonly listId = `rs-owner-list-${this.uid}`;
  readonly hintId = `rs-owner-hint-${this.uid}`;

  readonly search = signal('');
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly chosen = signal<StudyOwnerCandidate | null>(null);
  readonly refusedPick = signal<string | null>(null);
  readonly candidates = signal<PanelState<StudyOwnerCandidate[]>>(LOADING);
  readonly options = computed(() => this.candidates().data ?? []);
  readonly activeOptionId = computed(() =>
    this.open() && this.active() >= 0 && this.active() < this.options().length
      ? this.optionId(this.active())
      : null,
  );
  readonly name = ownerCandidateName;

  private readonly searches = new Subject<void>();
  private readonly searchSub = this.searches.pipe(debounceTime(300)).subscribe(() => this.load());
  private sub: Subscription | null = null;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.searchSub.unsubscribe();
    this.sub?.unsubscribe();
  }

  optionId(i: number): string {
    return `${this.listId}-opt-${i}`;
  }

  /** Reads the candidates for the current search; a newer search drops the older request. */
  load(): void {
    this.sub?.unsubscribe();
    this.candidates.set(LOADING);
    this.active.set(-1);
    this.sub = this.gov
      .ownerCandidates(this.studyId(), { search: this.search(), take: 20 })
      .subscribe({
        next: (r) =>
          this.candidates.set(
            envelopeState(r, 'The members who can own this study could not be read.'),
          ),
        error: (e: unknown) =>
          this.candidates.set(
            failureState(e, 'The members who can own this study could not be read.'),
          ),
      });
  }

  onInput(v: string): void {
    this.search.set(v);
    this.open.set(true);
    this.refusedPick.set(null);
    if (this.chosen()) {
      this.chosen.set(null);
      this.picked.emit(null);
    }
    this.searches.next();
  }

  onKey(e: KeyboardEvent): void {
    const n = this.options().length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.open.set(true);
        if (n) this.active.set(this.active() < n - 1 ? this.active() + 1 : 0);
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.open.set(true);
        if (n) this.active.set(this.active() > 0 ? this.active() - 1 : n - 1);
        break;
      case 'Home':
        if (this.open() && n) {
          e.preventDefault();
          this.active.set(0);
        }
        break;
      case 'End':
        if (this.open() && n) {
          e.preventDefault();
          this.active.set(n - 1);
        }
        break;
      case 'Enter': {
        const c = this.open() ? this.options()[this.active()] : undefined;
        if (c) {
          e.preventDefault();
          this.pick(c);
        }
        break;
      }
      case 'Escape':
        if (this.open()) {
          e.preventDefault();
          e.stopPropagation();
          this.open.set(false);
        } else if (this.search()) {
          e.preventDefault();
          e.stopPropagation();
          this.onInput('');
        }
        break;
    }
  }

  pick(c: StudyOwnerCandidate): void {
    if (c.isCurrentOwner) {
      this.refusedPick.set(`${ownerCandidateName(c)} already owns this study.`);
      return;
    }
    this.refusedPick.set(null);
    this.chosen.set(c);
    this.open.set(false);
    this.active.set(this.options().indexOf(c));
    this.picked.emit(c);
  }
}
