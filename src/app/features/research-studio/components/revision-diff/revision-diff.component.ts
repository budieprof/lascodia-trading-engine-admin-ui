import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatUtc } from '../../model/studio-format';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchStudyRevisionSummary } from '../../research-studio.types';
import type { DraftSnapshot } from '../../model/editor-history';
import type { ConflictCopy } from '../../model/draft-recovery';
import { compareCanonical } from '../../model/draft-conflict';
import { DiffViewComponent } from '../diff-view/diff-view.component';

interface Side {
  key: string;
  label: string;
  snapshot: DraftSnapshot | null;
  note: string | null;
}

/**
 * Revision diff (plan §1/§9): any two of the frozen revisions, the current draft and the kept conflict copies,
 * compared as the study's resolved settings (field by field), the document text and the feature program.
 */
@Component({
  selector: 'app-rs-revision-diff',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DiffViewComponent],
  template: `
    <div class="pick" role="group" aria-label="Choose what to compare">
      <label>
        From
        <select class="input" [ngModel]="from()" (ngModelChange)="from.set($event)">
          @for (o of options(); track o.key) {
            <option [value]="o.key">{{ o.label }}</option>
          }
        </select>
      </label>
      <button type="button" class="btn" (click)="swap()" aria-label="Swap the two sides">⇄</button>
      <label>
        To
        <select class="input" [ngModel]="to()" (ngModelChange)="to.set($event)">
          @for (o of options(); track o.key) {
            <option [value]="o.key">{{ o.label }}</option>
          }
        </select>
      </label>
    </div>
    @if (loadingKeys().length) {
      <p class="muted" role="status">Loading revision…</p>
    }
    @if (error()) {
      <p class="err" role="alert">{{ error() }}</p>
    }
    @if (comparison(); as c) {
      @if (fromSide()?.note || toSide()?.note) {
        <p class="muted small">
          @if (fromSide()?.note) {
            “{{ fromSide()?.note }}”
          }
          @if (fromSide()?.note && toSide()?.note) {
            →
          }
          @if (toSide()?.note) {
            “{{ toSide()?.note }}”
          }
        </p>
      }
      @if (c.nameChanged) {
        <p>Name: “{{ fromSide()?.snapshot?.name }}” → “{{ toSide()?.snapshot?.name }}”</p>
      }
      <h5>Settings that changed</h5>
      @if (c.planChanges.length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Changed settings table">
          <table class="tbl">
            <caption class="sr-only"> Resolved study settings that differ </caption>
            <thead>
              <tr>
                <th scope="col">Setting</th>
                <th scope="col">Change</th>
                <th scope="col">{{ fromSide()?.label }}</th>
                <th scope="col">{{ toSide()?.label }}</th>
              </tr>
            </thead>
            <tbody>
              @for (ch of c.planChanges; track ch.path) {
                <tr>
                  <td>
                    <code>{{ ch.path }}</code>
                  </td>
                  <td>{{ ch.kind }}</td>
                  <td>
                    <code>{{ show(ch.before) }}</code>
                  </td>
                  <td>
                    <code>{{ show(ch.after) }}</code>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted small">
          No resolved setting differs{{
            c.documentSummary.identical ? '' : ' (only layout, comments or spelling)'
          }}.
        </p>
      }
      <h5>Study document</h5>
      <p class="muted small" data-testid="rs-revdiff-doc-mode">
        @if (c.documentNormalized.from && c.documentNormalized.to) {
          Both sides compared in canonical form — keys sorted, two-space layout — so a frozen
          revision (stored minified by the engine) and the draft line up; comments and layout are
          not compared here.
        } @else {
          Raw text compared:
          {{
            !c.documentNormalized.from && !c.documentNormalized.to
              ? 'neither side parses'
              : (!c.documentNormalized.from ? fromSide()?.label : toSide()?.label) +
                ' does not parse'
          }}
          as JSON, so layout differences show as changes.
        }
      </p>
      <app-rs-diff-view
        [lines]="c.document"
        label="Document"
        [fromLabel]="fromSide()?.label ?? ''"
        [toLabel]="toSide()?.label ?? ''"
      />
      <h5>Feature program</h5>
      <app-rs-diff-view
        [lines]="c.program"
        label="Feature program"
        [fromLabel]="fromSide()?.label ?? ''"
        [toLabel]="toSide()?.label ?? ''"
      />
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .pick {
        display: flex;
        gap: 8px;
        align-items: flex-end;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }
      .pick label {
        display: flex;
        flex-direction: column;
        font-size: 0.82rem;
        gap: 2px;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 8px;
        background: transparent;
        color: inherit;
        max-width: 320px;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .muted {
        color: var(--text-tertiary);
        font-size: 0.85rem;
      }
      .small {
        font-size: 0.78rem;
      }
      .err {
        color: var(--loss);
      }
      h5 {
        font-size: 0.85rem;
        margin: 12px 0 4px;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
        vertical-align: top;
        word-break: break-word;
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
export class RevisionDiffComponent {
  private readonly api = inject(ResearchStudioApiService);

  readonly revisions = input.required<readonly ResearchStudyRevisionSummary[]>();
  readonly draft = input.required<DraftSnapshot>();
  readonly conflictCopies = input<readonly ConflictCopy[]>([]);
  /** Preselect (e.g. "compare this revision with the draft"). */
  readonly initialFrom = input<string | null>(null);
  readonly initialTo = input<string | null>(null);

  readonly from = signal('');
  readonly to = signal('draft');
  readonly error = signal<string | null>(null);
  private readonly loaded = signal<Record<number, DraftSnapshot>>({});
  readonly loadingKeys = signal<string[]>([]);

  readonly options = computed<Side[]>(() => {
    const loaded = this.loaded();
    const out: Side[] = [
      { key: 'draft', label: 'Current draft (in this editor)', snapshot: this.draft(), note: null },
    ];
    for (const r of this.revisions()) {
      out.push({
        key: `rev:${r.id}`,
        label: `Revision ${r.revisionNumber}${r.note ? ` — ${r.note}` : ''} (${formatUtc(r.createdAtUtc, 'd MMM y, HH:mm')})`,
        snapshot: loaded[r.id] ?? null,
        note: r.note,
      });
    }
    for (const c of this.conflictCopies()) {
      out.push({
        key: `copy:${c.id}`,
        label: `Kept copy — ${c.side === 'mine' ? 'this browser' : 'saved elsewhere'} (${formatUtc(c.keptAtUtc, 'd MMM, HH:mm')})`,
        snapshot: c,
        note: c.note,
      });
    }
    return out;
  });

  readonly fromSide = computed(() => this.options().find((o) => o.key === this.from()) ?? null);
  readonly toSide = computed(() => this.options().find((o) => o.key === this.to()) ?? null);
  readonly comparison = computed(() => {
    const a = this.fromSide()?.snapshot;
    const b = this.toSide()?.snapshot;
    if (!a || !b) return null;
    const c = compareCanonical(a, b);
    // A frozen revision carries no study name of its own (the name lives on the study): never report it as changed.
    return this.from().startsWith('rev:') || this.to().startsWith('rev:')
      ? { ...c, nameChanged: false }
      : c;
  });

  constructor() {
    effect(() => {
      const revs = this.revisions();
      const f = this.initialFrom();
      const t = this.initialTo();
      untracked(() => {
        if (f) this.from.set(f);
        else if (!this.from() && revs.length) this.from.set(`rev:${revs[0].id}`);
        else if (!this.from()) this.from.set('draft');
        if (t) this.to.set(t);
      });
    });
    effect(() => {
      for (const key of [this.from(), this.to()]) untracked(() => this.ensureLoaded(key));
    });
  }

  swap(): void {
    const f = this.from();
    this.from.set(this.to());
    this.to.set(f);
  }

  show(v: unknown): string {
    if (v === undefined) return '—';
    const s = JSON.stringify(v);
    return s.length > 120 ? `${s.slice(0, 119)}…` : s;
  }

  private ensureLoaded(key: string): void {
    const m = /^rev:(\d+)$/.exec(key);
    if (!m) return;
    const id = Number(m[1]);
    if (this.loaded()[id] || this.loadingKeys().includes(key)) return;
    this.loadingKeys.update((k) => [...k, key]);
    this.api.revision(id).subscribe({
      next: (r) => {
        this.loadingKeys.update((k) => k.filter((x) => x !== key));
        if (!r.data) {
          this.error.set(r.message ?? 'The revision could not be loaded.');
          return;
        }
        const rev = r.data;
        this.loaded.update((l) => ({
          ...l,
          [id]: { studyJson: rev.studyJson, featureSource: rev.featureSource, name: '' },
        }));
      },
      error: () => {
        this.loadingKeys.update((k) => k.filter((x) => x !== key));
        this.error.set('The revision could not be loaded.');
      },
    });
  }
}
