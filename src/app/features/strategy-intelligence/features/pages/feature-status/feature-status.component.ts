import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { REBUILD_WORD, coverageOf, entriesOf } from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureCatalogueStatus } from '../../types/feature.types';

/**
 * Catalogue status: the switches (platform and organisation), the last build / scan, COVERAGE of the last build per kind
 * (every feature a source enumerates vs catalogued, with the missing keys — the "every feature catalogued" check), counts
 * by kind and timing, equivalences, queued evaluations and the data limits. `smx.admin` may request a rebuild (typed word).
 * Counts are the engine's over what the viewer may see: a private study's features are not in them.
 */
@Component({
  selector: 'app-feature-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Status &amp; coverage</h2>
      <span class="row">
        @if (canAdmin) {
          <button type="button" class="btn btn-sm" (click)="review()" data-testid="fc-rebuild">
            Request a rebuild…
          </button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </span>
    </div>
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        role="status"
        data-testid="fc-rebuild-notice"
      >
        <span>{{ n.text }}</span>
      </p>
    }
    <app-rs-panel-state [state]="state()" (retry)="load()" />
    @if (s(); as s) {
      <section class="panel" aria-labelledby="fc-sw-h" data-testid="fc-switches">
        <h3 id="fc-sw-h">Switches and passes</h3>
        @if (!s.platformEnabled || !s.enabled) {
          <p class="notice notice--warn" role="status" data-testid="fc-off">
            <span>
              The catalogue is off
              {{ !s.platformEnabled ? 'for the platform' : 'for this organisation' }} ({{
                s.source
              }}): nothing is built or evaluated, and a declaration or evaluation request is
              refused.
            </span>
          </p>
        }
        <dl class="kv">
          <dt>Platform</dt>
          <dd>{{ s.platformEnabled ? 'on' : 'off' }}</dd>
          <dt>Organisation</dt>
          <dd>{{ s.enabled ? 'on' : 'off' }} ({{ s.source }})</dd>
          <dt>Last build</dt>
          <dd>{{ utc(s.lastBuildAtUtc) }}</dd>
          <dt>Last equivalence scan</dt>
          <dd>{{ utc(s.lastScanAtUtc) }}</dd>
          <dt>Rebuild requested</dt>
          <dd>
            {{
              s.rebuildRequestedAtUtc
                ? utc(s.rebuildRequestedAtUtc) + ' — runs on the next pass'
                : 'no'
            }}
          </dd>
          @if (s.lastError) {
            <dt>Last error</dt>
            <dd class="bad" data-testid="fc-last-error">{{ s.lastError }}</dd>
          }
        </dl>
      </section>

      <section class="panel" aria-labelledby="fc-cov-h" data-testid="fc-coverage">
        <h3 id="fc-cov-h">Coverage of the last build</h3>
        @if (coverage(); as rows) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Coverage per kind">
            <table class="tbl">
              <caption class="sr-only">
                Features each source enumerates against those catalogued
              </caption>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Enumerated</th>
                  <th scope="col">Catalogued</th>
                  <th scope="col">Gap</th>
                  <th scope="col">Missing keys</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows; track c.kind) {
                  <tr [attr.data-testid]="'fc-cov-' + c.kind">
                    <td>{{ c.kind }}</td>
                    @if (!c.recorded) {
                      <td colspan="4" class="small">
                        <span class="pill tone-muted">unknown</span>
                        not in the last build's coverage — neither complete nor missing
                      </td>
                    } @else {
                      <td>{{ c.enumerated }}</td>
                      <td>{{ c.catalogued }}</td>
                      <td>
                        @if (c.complete) {
                          <span class="pill tone-ok">complete</span>
                        } @else {
                          <span class="pill tone-bad">{{ c.gap }} not catalogued</span>
                        }
                      </td>
                      <td class="small">
                        {{ c.missing.join(', ') || '—' }}
                        @if (c.missingTruncated) {
                          <span class="muted">(first {{ c.missing.length }} shown)</span>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small" data-testid="fc-cov-none">
            No build recorded yet: coverage is unknown, not complete.
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="fc-cnt-h" data-testid="fc-counts">
        <h3 id="fc-cnt-h">Current features (visible to you)</h3>
        <dl class="kv">
          @for (k of byKind(); track k.key) {
            <dt>{{ k.key }}</dt>
            <dd>
              <a [routerLink]="['entries']" [queryParams]="{ kind: k.key }">{{ k.value }}</a>
            </dd>
          }
          @for (t of byTiming(); track t.key) {
            <dt>{{ t.key }}</dt>
            <dd>
              <a [routerLink]="['entries']" [queryParams]="{ timing: t.key }">{{ t.value }}</a>
            </dd>
          }
          <dt>Equivalences</dt>
          <dd>
            <a routerLink="equivalences">{{ s.equivalences }}</a> ({{ s.renamedEquivalences }}
            renamed copies) — reported, never merged
          </dd>
          <dt>Evaluations queued or running</dt>
          <dd>
            <a routerLink="evaluations">{{ s.evaluationsQueued }}</a>
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="fc-lim-h">
        <h3 id="fc-lim-h">Data limits</h3>
        <ul class="plain" data-testid="fc-limits">
          @for (l of s.dataLimits; track $index) {
            <li class="small">{{ l }}</li>
          }
        </ul>
      </section>
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Request a full rebuild?"
      message="The worker rebuilds the whole catalogue on its next pass: versions are written only where a definition, lineage or timing changed; nothing is deleted and no research, risk or strategy changes."
      confirmLabel="Request rebuild"
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== word"
      (confirm)="rebuild()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class FeatureStatusPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly utc = utc;
  readonly word = REBUILD_WORD;
  readonly state = signal<PanelState<FeatureCatalogueStatus>>(LOADING);
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly s = computed(() => this.state().data);
  readonly coverage = computed(() => coverageOf(this.s()));
  readonly byKind = computed(() => entriesOf(this.s()?.currentByKind));
  readonly byTiming = computed(() => entriesOf(this.s()?.currentByTiming));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the catalogue status.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the catalogue status.'));
      },
    });
  }

  review(): void {
    this.typed.set('');
    this.confirming.set(true);
  }

  rebuild(): void {
    if (this.typed().trim() !== this.word) return;
    this.busy.set(true);
    this.api.rebuild().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status) {
          this.notice.set({
            tone: 'ok',
            text: `${r.message || 'Rebuild requested'}: the worker rebuilds on its next pass.`,
          });
          this.load(true);
        } else if (r?.responseCode === '-202-approval')
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        else
          this.notice.set({ tone: 'bad', text: r?.message || 'The engine refused the rebuild.' });
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the rebuild.').message,
        });
      },
    });
  }
}
