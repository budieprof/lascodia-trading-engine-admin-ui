import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { RkFactGridComponent, spaced, type RkFact } from '@shared/components/research-kit';

import type { ResearchStudyEvent } from '../../research-studio.types';
import {
  EVENT_GROUP_LABELS,
  type EventGroup,
  type FeedMode,
  eventGroup,
  eventLabel,
  eventTarget,
  eventTone,
  filterEvents,
} from '../../model/activity';
import { StudioUtcPipe } from '../studio-pipes';
import { draftSavedImpact } from '../../model/change-impact';

const PAGE = 100;

/**
 * The study's audit history (plan §9 audit; engine append-only `ResearchStudyEvent`): every edit, run, holdout read,
 * export and release step with who and when, newest first, filterable, each linked to what it concerns. Shows how it
 * keeps up (live push or polling) and when it last caught up.
 */
@Component({
  selector: 'app-rs-activity-feed',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, JsonPipe, FormsModule, RouterLink, RkFactGridComponent],
  template: `
    <header class="head">
      <span [class]="'mode mode--' + mode()" role="status">
        {{
          mode() === 'live'
            ? 'Live'
            : mode() === 'polling'
              ? 'Polling (live updates unavailable)'
              : 'Offline — retrying'
        }}
        @if (lastSyncAt()) {
          · updated {{ lastSyncAt() | rsUtc: 'HH:mm:ss' }}
        }
        @if (loading()) {
          · reading…
        }
      </span>
      <button type="button" class="btn" (click)="refresh.emit()">Refresh</button>
    </header>
    @if (error()) {
      <p class="err" role="alert">{{ error() }}</p>
    }
    <div class="filters" role="group" aria-label="Filter the history">
      <label class="search">
        <span class="sr-only">Search the history</span>
        <input
          class="input"
          type="search"
          placeholder="Search summary, person or kind"
          [ngModel]="text()"
          (ngModelChange)="text.set($event); shown.set(PAGE)"
        />
      </label>
      @for (g of groupKeys; track g) {
        <label class="chip">
          <input type="checkbox" [checked]="groups().has(g)" (change)="toggle(g)" />
          {{ groupLabel(g) }} ({{ counts()[g] ?? 0 }})
        </label>
      }
    </div>
    <ol class="list" aria-label="History, newest first">
      @for (e of visible(); track e.id) {
        <li [class]="'ev ev--' + tone(e.kind)">
          <div class="line">
            <span class="kind">{{ label(e.kind) }}</span>
            <span class="muted small"
              >{{ e.atUtc | rsUtc: 'd MMM y, HH:mm:ss' }} · {{ e.actor }}</span
            >
          </div>
          <div>{{ e.summary }}</div>
          @if (e.kind === 'study.draftSaved') {
            @if (impact(e); as im) {
              <p class="small impact" [attr.data-testid]="'rs-act-impact-' + e.id">
                Against
                {{
                  im.againstRevisionId !== null
                    ? 'revision #' + im.againstRevisionId
                    : 'no revision yet'
                }}:
                {{
                  im.changedStages.length
                    ? im.changedStages.join(', ') + ' changed'
                    : 'no stage changed'
                }}
                @if (im.recompute.length) {
                  · recompute {{ im.recompute.join(', ') }}
                }
                · {{ im.requiresFits ? 'fits needed' : 'no fit needed' }} · bindings touched:
                {{ im.bindingsTouched }}
              </p>
            }
          }
          @if (facts(e); as f) {
            @if (f.length) {
              <rk-fact-grid
                class="facts"
                [facts]="f"
                [columns]="3"
                [attr.data-testid]="'rs-act-facts-' + e.id"
              />
            }
          }
          <div class="row">
            @if (target(e); as t) {
              <button type="button" class="link" (click)="open.emit(e)">
                Open {{ e.subjectType }}
                @if (t.id) {
                  #{{ t.id }}
                }
              </button>
            } @else if (link(e); as l) {
              <!-- Every event that names a record links to it (shares, proposals, schedules, quarantines,
                   notebooks in this study; bindings on the bindings page). -->
              <a
                class="link"
                [routerLink]="l.route"
                [queryParams]="l.query"
                [attr.data-testid]="'rs-act-open-' + e.id"
                >Open {{ e.subjectType }}{{ e.subjectId ? ' #' + e.subjectId : '' }}</a
              >
            }
            @if (e.details) {
              <details>
                <summary class="small">Raw</summary>
                <pre>{{ e.details | json }}</pre>
              </details>
            }
          </div>
        </li>
      } @empty {
        <li class="muted">{{ loading() ? 'Reading the history…' : 'Nothing recorded yet.' }}</li>
      }
    </ol>
    @if (filtered().length > shown()) {
      <button type="button" class="btn" (click)="shown.set(shown() + PAGE)">
        Show older ({{ filtered().length - shown() }} more)
      </button>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        font-size: 0.84rem;
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }
      .mode {
        font-size: 0.78rem;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
      }
      .mode--live {
        color: var(--profit);
        border-color: var(--profit);
      }
      .mode--polling,
      .mode--offline {
        color: var(--warning, #ff9500);
        border-color: var(--warning, #ff9500);
      }
      .filters {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
        align-items: center;
        margin-bottom: 8px;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 8px;
        background: transparent;
        color: inherit;
        min-width: min(100%, 160px);
        max-width: 100%;
      }
      .chip {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        font-size: 0.8rem;
      }
      .search {
        flex: 1 1 160px;
        min-width: 0;
        max-width: 320px;
      }
      .search .input {
        width: 100%;
        box-sizing: border-box;
      }
      .facts {
        display: block;
        margin: 4px 0;
      }
      .list {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: 4px;
      }
      .ev {
        border-left: 3px solid var(--border);
        padding: 4px 8px;
      }
      .ev--ok {
        border-left-color: var(--profit);
      }
      .ev--bad {
        border-left-color: var(--loss);
      }
      .ev--warn {
        border-left-color: var(--warning, #ff9500);
      }
      .ev--info {
        border-left-color: var(--accent, #0071e3);
      }
      .line {
        display: flex;
        gap: 8px;
        align-items: baseline;
        flex-wrap: wrap;
      }
      .kind {
        font-weight: 600;
      }
      .row {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        flex-wrap: wrap;
      }
      pre {
        font-size: 0.72rem;
        max-width: 100%;
        overflow: auto;
        margin: 2px 0;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.76rem;
      }
      .err {
        color: var(--loss);
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        margin-top: 6px;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.8rem;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class ActivityFeedComponent {
  readonly PAGE = PAGE;
  readonly groupKeys = Object.keys(EVENT_GROUP_LABELS) as EventGroup[];

  readonly events = input.required<readonly ResearchStudyEvent[]>();
  readonly mode = input<FeedMode>('polling');
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly lastSyncAt = input<number | null>(null);
  readonly refresh = output<void>();
  readonly open = output<ResearchStudyEvent>();

  readonly text = signal('');
  readonly groups = signal<ReadonlySet<EventGroup>>(new Set());
  readonly shown = signal(PAGE);

  readonly counts = computed(() => {
    const c: Partial<Record<EventGroup, number>> = {};
    for (const e of this.events()) {
      const g = eventGroup(e.kind);
      c[g] = (c[g] ?? 0) + 1;
    }
    return c;
  });
  readonly filtered = computed(() =>
    filterEvents(this.events(), this.groups(), this.text()).slice().reverse(),
  );
  readonly visible = computed(() => this.filtered().slice(0, this.shown()));

  toggle(g: EventGroup): void {
    const next = new Set(this.groups());
    if (next.has(g)) next.delete(g);
    else next.add(g);
    this.groups.set(next);
    this.shown.set(PAGE);
  }

  /** Roadmap S1: the DraftSaved row's `details.impact` (null for a save recorded before the field). */
  impact(e: ResearchStudyEvent) {
    return draftSavedImpact(e.details);
  }

  label(kind: string): string {
    return eventLabel(kind);
  }

  groupLabel(g: EventGroup): string {
    return EVENT_GROUP_LABELS[g];
  }

  tone(kind: string): string {
    return eventTone(kind);
  }

  target(e: ResearchStudyEvent) {
    return eventTarget(e);
  }

  /**
   * A link for the subjects the editor's "Open" does not select (it handles runs, releases, revisions and holdouts):
   * governance records open the Sharing tab, notebook records the Notebooks tab, a binding the bindings page.
   */
  link(
    e: ResearchStudyEvent,
  ): { route: (string | number)[]; query: Record<string, string | number> } | null {
    const type = (e.subjectType ?? '').toLowerCase();
    const study = e.studyId;
    if (type === 'binding' || e.kind.startsWith('binding.'))
      return e.subjectId
        ? { route: ['/research-studio', 'bindings'], query: { binding: e.subjectId } }
        : null;
    if (!study) return null;
    if (/^(share|proposal|schedule|quarantine|visibility|owner)/.test(type) ||
      /^(share|proposal|schedule|quarantine)\./.test(e.kind))
      return { route: ['/research-studio', study], query: { tab: 'sharing' } };
    if (/^(notebook|modelimport|import|customtrainer)/.test(type) || e.kind.startsWith('notebook.'))
      return { route: ['/research-studio', study], query: { tab: 'notebooks' } };
    return null;
  }

  /**
   * The event's details as labelled facts (scalar fields only; nested values stay in "Raw"). The draft-saved impact has
   * its own line above, so it is not repeated.
   */
  facts(e: ResearchStudyEvent): RkFact[] {
    const d = e.details;
    if (!d) return [];
    const out: RkFact[] = [];
    for (const [k, v] of Object.entries(d)) {
      if (k === 'impact') continue;
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
        out.push({
          label: spaced(k),
          value: v === null ? null : typeof v === 'boolean' ? (v ? 'yes' : 'no') : (v as string | number),
          mono: typeof v === 'string' && /^[0-9a-f]{16,}$/i.test(v),
          empty: 'not recorded',
        });
      }
      if (out.length >= 9) break;
    }
    return out;
  }
}
