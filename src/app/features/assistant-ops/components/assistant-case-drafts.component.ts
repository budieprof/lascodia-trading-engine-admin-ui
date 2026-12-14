import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { NotificationService } from '@core/notifications/notification.service';
import { Permission } from '@core/auth/permissions.generated';
import { LscCanDirective } from '@core/auth/can.directive';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { errorText } from '@features/iam/iam.logic';

import { AssistantOpsApiService } from '../assistant-ops-api.service';
import { evidenceLinkTarget, evidenceLinkText } from '../assistant-outcomes.logic';
import { sourceLabel } from '../assistant-ops.logic';
import type { AssistantEvalCaseDraft, AssistantEvidenceLink } from '../assistant-ops.types';

/**
 * Draft eval cases the engine wrote from failures (Lessons → Drafts). Promote one = "make this a case": it joins the export
 * (skeletons + an extraction script) to be extracted and curated into the suite. Reject = not a useful case.
 */
@Component({
  selector: 'app-assistant-case-drafts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LscCanDirective, RelativeTimePipe],
  template: `
    <section class="card" aria-label="Draft eval cases">
      <header class="card-head">
        <h3>Draft eval cases</h3>
        <span class="sub"
          >Written by the engine from the same failures · promote the ones worth a permanent
          test</span
        >
        <span class="spacer"></span>
        <div class="seg" role="group" aria-label="Case draft status">
          @for (s of statuses; track s.value) {
            <button type="button" [class.on]="status() === s.value" (click)="setStatus(s.value)">
              {{ s.label }}
            </button>
          }
        </div>
        <button type="button" class="act" [disabled]="exporting()" (click)="exportPromoted()">
          {{ exporting() ? 'Exporting…' : 'Export promoted' }}
        </button>
      </header>
      @if (error(); as e) {
        <p class="pad problem" role="alert">{{ e }}</p>
      } @else if (drafts().length === 0) {
        <p class="pad muted">
          {{ loaded() ? 'No draft cases with this status.' : 'Loading…' }}
        </p>
      } @else {
        <ul class="rows">
          @for (d of drafts(); track d.id) {
            <li>
              <div class="row-head">
                <span class="status">{{ d.status }}</span>
                <strong>{{ d.caseId }}</strong>
                <span class="muted">{{ source(d.source) }} · {{ d.caseKind }}</span>
                <span class="spacer"></span>
                <span class="muted small">{{ d.updatedAtUtc | relativeTime }}</span>
              </div>
              <p class="title">{{ d.title }}</p>
              <ul class="guards">
                @for (g of d.guards; track $index) {
                  <li>{{ g }}</li>
                }
              </ul>
              @if (d.evidence) {
                <details>
                  <summary>Evidence</summary>
                  <pre>{{ d.evidence }}</pre>
                </details>
              }
              <div class="links">
                @for (l of d.evidenceLinks; track l.kind + l.id) {
                  @if (target(l); as t) {
                    <a [routerLink]="t.route" [queryParams]="t.queryParams">{{ t.label }}</a>
                  } @else {
                    <span class="muted">{{ text(l) }}</span>
                  }
                  {{ ' ' }}
                }
                @if (d.lessonId) {
                  <span class="muted">· lesson draft #{{ d.lessonId }}</span>
                }
              </div>
              @if (d.extractCommand) {
                <code
                  class="cmd"
                  title="Run on mac2 (read-only), then curate per docs/assistant-evals.md"
                  >{{ d.extractCommand }}</code
                >
              }
              <div class="actions" *lscCan="operatorKey">
                @if (d.status !== 'Promoted') {
                  <button
                    type="button"
                    class="act primary"
                    [disabled]="busy()"
                    (click)="decide(d, 'promote')"
                  >
                    Promote to a case
                  </button>
                }
                @if (d.status !== 'Rejected') {
                  <button
                    type="button"
                    class="act"
                    [disabled]="busy()"
                    (click)="decide(d, 'reject')"
                  >
                    Reject
                  </button>
                }
              </div>
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: [
    `
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
      }
      .card-head {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-3);
        align-items: center;
        padding: var(--space-3) var(--space-4);
      }
      h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .sub {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .spacer {
        flex: 1;
      }
      .seg {
        display: inline-flex;
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .seg button {
        border: none;
        background: transparent;
        color: var(--text-secondary);
        padding: 3px 9px;
        font-size: var(--text-xs);
        cursor: pointer;
      }
      .seg button.on {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .act {
        font: inherit;
        font-size: var(--text-xs);
        padding: 3px 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        cursor: pointer;
      }
      .act.primary {
        border-color: var(--accent);
        color: var(--accent);
      }
      .pad {
        padding: 0 var(--space-4) var(--space-3);
        margin: 0;
      }
      .rows {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .rows > li {
        border-top: 1px solid var(--border);
        padding: var(--space-3) var(--space-4);
        font-size: var(--text-sm);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .row-head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .status {
        font-size: var(--text-xs);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 0 7px;
      }
      .title {
        margin: 0;
      }
      .guards {
        margin: 0;
        padding-left: 18px;
        color: var(--text-secondary);
      }
      pre {
        white-space: pre-wrap;
        font-size: var(--text-xs);
        margin: 4px 0;
      }
      .links {
        font-size: var(--text-xs);
      }
      .links a {
        color: var(--accent);
      }
      .cmd {
        font-size: var(--text-xs);
        background: var(--bg-primary);
        padding: 2px 6px;
        border-radius: var(--radius-sm);
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        gap: var(--space-2);
      }
      .problem {
        color: var(--loss);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: var(--text-xs);
      }
    `,
  ],
})
export class AssistantCaseDraftsComponent {
  private readonly api = inject(AssistantOpsApiService);
  private readonly notify = inject(NotificationService);

  protected readonly operatorKey = Permission.AccessOperator;
  protected readonly statuses = [
    { value: 'Draft', label: 'To review' },
    { value: 'Promoted', label: 'Promoted' },
    { value: 'Rejected', label: 'Rejected' },
  ];

  readonly status = signal('Draft');
  readonly drafts = signal<AssistantEvalCaseDraft[]>([]);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly exporting = signal(false);

  constructor() {
    this.load();
  }

  load(): void {
    this.api.evalCaseDrafts(this.status()).subscribe({
      next: (rows) => {
        this.drafts.set(rows);
        this.loaded.set(true);
        this.error.set(null);
      },
      error: (e: unknown) => {
        this.loaded.set(true);
        this.error.set(
          errorText(
            e,
            'The engine did not answer GET assistant/lessons/drafts/eval-cases (an older engine does not have it).',
          ),
        );
      },
    });
  }

  setStatus(value: string): void {
    if (value === this.status()) return;
    this.status.set(value);
    this.drafts.set([]);
    this.loaded.set(false);
    this.load();
  }

  decide(d: AssistantEvalCaseDraft, action: 'promote' | 'reject'): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api.reviewEvalCaseDraft(d.id, action).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify.success(
          action === 'promote'
            ? `Case ${d.caseId} promoted — export it, extract it and curate it into the suite.`
            : `Case draft ${d.caseId} rejected.`,
        );
        this.load();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(errorText(e, 'The decision was not saved.'));
      },
    });
  }

  /** Downloads the promoted drafts (skeletons + extraction script) as one JSON file. */
  exportPromoted(): void {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.api.exportEvalCaseDrafts().subscribe({
      next: (bundle) => {
        this.exporting.set(false);
        if (!bundle || bundle.count === 0) {
          this.notify.info('No promoted case drafts to export.');
          return;
        }
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `assistant-eval-case-drafts-${bundle.exportedAtUtc.slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e: unknown) => {
        this.exporting.set(false);
        this.error.set(errorText(e, 'The export failed.'));
      },
    });
  }

  protected source = sourceLabel;
  protected target = evidenceLinkTarget;
  protected text(l: AssistantEvidenceLink): string {
    return evidenceLinkText(l);
  }
}
