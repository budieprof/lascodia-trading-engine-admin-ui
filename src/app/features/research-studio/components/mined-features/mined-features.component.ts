import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';

import { ApiError } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { RkConfirmActionComponent } from '@shared/components/research-kit';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import {
  copiedSentence,
  copyIntoStudyBlocker,
  copyRefusalText,
  verifiesRoundTrip,
} from '../../model/feature-copy';
import { docValue } from '../../model/data-edits';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { fmt } from '../../research-studio.logic';
import type { MinedFeature } from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * W4 mined (symbolic) features → Research Studio (`GET mined-features`, `POST mined-features/{id}/copy-as-draft`): the
 * engine translates the frozen expression node by node to Pine and VERIFIES it bar by bar against the platform's
 * evaluator; when it cannot (cross-asset leaves, a mismatch) the feature is kept as a frozen native feature. Copy into
 * THIS study's saved draft (only with nothing unsaved here; the engine rewrites the study document as plain JSON), or
 * as a new study.
 */
@Component({
  selector: 'app-rs-mined-features',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, PanelStateComponent, RkConfirmActionComponent],
  template: `
    <section class="panel" aria-labelledby="rs-mf-title" data-testid="rs-mined-features">
      <header class="panel__head">
        <h3 id="rs-mf-title">Mined features</h3>
        <span class="row">
          <label class="field"
            ><span>Symbol</span><input class="input num" [(ngModel)]="symbol" (change)="load()"
          /></label>
          <label class="field"
            ><span>Timeframe</span
            ><input class="input num" [(ngModel)]="timeframe" (change)="load()"
          /></label>
          <label class="field"
            ><span>Status</span>
            <select class="input" [(ngModel)]="status" (change)="load()">
              <option value="">any</option>
              <option value="Candidate">Candidate</option>
              <option value="Promoted">Promoted</option>
              <option value="Retired">Retired</option>
              <option value="Rejected">Rejected</option>
            </select>
          </label>
          <button type="button" class="btn btn-sm" (click)="load()" data-testid="rs-mf-load">
            {{ state().status === 'idle' ? 'List' : 'Refresh' }}
          </button>
        </span>
      </header>
      <app-rs-panel-state
        [state]="state()"
        emptyText="No mined feature matches these filters."
        (retry)="load()"
      />
      @if (result(); as r) {
        <p class="banner banner--ok" role="status" data-testid="rs-mf-result">{{ r }}</p>
      }

      @if (failure(); as f) {
        <p class="banner banner--error" role="alert" data-testid="rs-mf-refusal">{{ f }}</p>
      }
      @if (state().data; as list) {
        @if (blocker(); as b) {
          <p class="small warn" role="note">Copy into this study: {{ b }}</p>
        }
        <p class="hint">
          Copying into this study inserts the feature's metadata (and a frozen native feature when
          it cannot be translated) into the SAVED document, keeping its layout, and appends the plot
          to the feature program.
        </p>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Mined features table">
          <table class="tbl">
            <caption>
              {{
                list.length
              }}
              feature(s)
            </caption>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">Market</th>
                <th scope="col">Status</th>
                <th scope="col" class="num">IC train / valid / live</th>
                <th scope="col">Shape</th>
                <th scope="col" class="num">Horizon (bars)</th>
                <th scope="col">Translation</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (m of list; track m.id) {
                <tr>
                  <th scope="row">
                    #{{ m.id }} {{ m.name }}
                    <div class="small muted">mined {{ m.minedAt | rsUtc: 'd MMM y' }}</div>
                  </th>
                  <td>{{ m.symbol }} {{ m.timeframe }}</td>
                  <td>{{ m.status }}</td>
                  <td class="num nowrap">
                    {{ fmt(m.trainingIc, 3) }} / {{ fmt(m.validationIc, 3) }} /
                    {{ fmt(m.liveIc, 3) }}
                  </td>
                  <td>
                    {{ m.nodeCount }} nodes · depth {{ m.depth }} · lookback {{ m.lookback }} bars
                  </td>
                  <td class="num">{{ m.forwardReturnHorizonBars }}</td>
                  <td>
                    {{ m.translatable ? 'Pine (verified on copy)' : 'native (frozen tree)' }}
                    @if (m.translationNote) {
                      <div class="small muted">{{ m.translationNote }}</div>
                    }
                  </td>
                  <td>
                    @if (canCopy()) {
                      <span class="row">
                        <label class="field"
                          ><span class="sr-only">Output name for #{{ m.id }}</span>
                          <input
                            class="input num"
                            [placeholder]="'output name'"
                            [ngModel]="names()[m.id] ?? ''"
                            (ngModelChange)="setName(m.id, $event)"
                          />
                        </label>
                        <!-- Kit §10: both copies write on the server — each is confirmed first; the row's test ids
                             stay on the buttons that open the confirmations. -->
                        <rk-confirm-action
                          label="Copy into this study…"
                          [title]="'Copy mined feature #' + m.id + ' into this study'"
                          [summary]="
                            'Insert ' +
                            m.name +
                            ' into this study’s SAVED draft on the server and reload the editor from it.'
                          "
                          [changes]="[
                            'The saved draft gets the feature’s metadata (or a frozen native feature) and the plot appended to the feature program, as a new draft version.',
                          ]"
                          [unchanged]="[
                            'Frozen revisions and runs are not changed.',
                            'The mined feature itself is not changed.',
                          ]"
                          undo="Undo by removing the feature from the draft (Undo in the editor does not reach the server save)."
                          confirmLabel="Copy into the saved draft"
                          variant="secondary"
                          [busy]="busy() === m.id"
                          busyLabel="Copying…"
                          [disabled]="busy() !== null || !!blocker()"
                          [testId]="'rs-mf-copy-' + m.id"
                          (confirmed)="copyInto(m)"
                        />
                        @if (!readOnly()) {
                          <rk-confirm-action
                            label="Copy as a new study…"
                            [title]="'Copy mined feature #' + m.id + ' as a new study'"
                            [summary]="
                              'Create a new private study, “Mined feature ' +
                              m.name +
                              '”, holding this feature, and open it.'
                            "
                            [changes]="[
                              'A new study is created in your organisation, private to you.',
                            ]"
                            [unchanged]="['This study and its draft are not changed.']"
                            undo="Archive the new study from its History tab if you do not want it."
                            confirmLabel="Create the study"
                            variant="secondary"
                            [disabled]="busy() !== null"
                            [testId]="'rs-mf-copy-new-' + m.id"
                            (confirmed)="copyNew(m)"
                          />
                        }
                      </span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (!canCopy()) {
        <p class="small muted">Copying needs studio.edit.</p>
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class MinedFeaturesComponent {
  private readonly api = inject(StudioDataApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  /** True while the section is on screen: the list is read on the first visit (no "List" click needed). */
  readonly active = input(false);
  /** The saved draft changed on the server: the page reloads it. */
  readonly draftReplaced = output<string>();

  readonly fmt = fmt;
  symbol = '';
  timeframe = '';
  status = '';
  readonly state = signal<PanelState<MinedFeature[]>>(IDLE);
  readonly busy = signal<number | null>(null);
  readonly result = signal<string | null>(null);
  readonly failure = signal<string | null>(null);
  readonly names = signal<Record<number, string>>({});
  private sub: Subscription | null = null;
  private initialised = false;

  readonly canCopy = computed(() => this.auth.hasPermission('studio.edit'));
  readonly blocker = computed(() =>
    copyIntoStudyBlocker({
      readOnly: this.readOnly(),
      dirty: this.dirty(),
      studyJson: this.studyJson(),
      studyId: this.studyId(),
    }),
  );

  constructor() {
    effect(() => {
      if (!this.active()) return;
      untracked(() => {
        if (this.state().status === 'idle') this.load();
      });
    });
  }

  setName(id: number, v: string): void {
    this.names.update((n) => ({ ...n, [id]: v }));
  }

  load(): void {
    if (!this.initialised) {
      this.initialised = true;
      if (!this.symbol)
        this.symbol = String(docValue(this.studyJson(), ['dataset', 'symbol']) ?? '');
      if (!this.timeframe)
        this.timeframe = String(docValue(this.studyJson(), ['dataset', 'timeframe']) ?? '');
    }
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api
      .minedFeatures({
        symbol: this.symbol.trim() || null,
        timeframe: this.timeframe.trim() || null,
        status: this.status || null,
        take: 100,
      })
      .subscribe({
        next: (r) => this.state.set(envelopeState(r, 'The mined features could not be read.')),
        error: (e: unknown) =>
          this.state.set(failureState(e, 'The mined features could not be read.')),
      });
  }

  copyInto(m: MinedFeature): void {
    if (this.blocker() || !this.canCopy()) return;
    this.busy.set(m.id);
    this.result.set(null);
    this.failure.set(null);
    this.api
      .copyMinedFeature(m.id, {
        studyId: this.studyId(),
        draftVersion: this.draftVersion(),
        outputName: this.names()[m.id]?.trim() || null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(null);
          if (!r.status || !r.data) {
            this.failure.set(copyRefusalText(r.message, 'The feature was not copied.'));
            return;
          }
          const proved = verifiesRoundTrip(this.studyJson(), r.data);
          const text =
            copiedSentence(m, r.data) +
            (r.data.textPreserving && !proved
              ? ' The draft changed elsewhere since this editor loaded it: the engine’s saved text is adopted.'
              : '');
          this.result.set(text);
          this.draftReplaced.emit(text);
        },
        error: (e: unknown) => {
          this.busy.set(null);
          const f = writeFailure(e, 'The feature was not copied.');
          // A refusal the engine answered (not a lost connection) changed nothing: it validates before it saves.
          this.failure.set(
            engineAnswered(e)
              ? copyRefusalText(f.message, 'The feature was not copied.')
              : f.message,
          );
        },
      });
  }

  copyNew(m: MinedFeature): void {
    // A read-only study offers no write — creating a study from here included (brief §10).
    if (!this.canCopy() || this.readOnly()) return;
    this.busy.set(m.id);
    this.result.set(null);
    this.failure.set(null);
    this.api
      .copyMinedFeature(m.id, {
        name: `Mined feature ${m.name}`,
        outputName: this.names()[m.id]?.trim() || null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(null);
          if (!r.status || !r.data) {
            this.failure.set(r.message ?? 'The study was not created.');
            return;
          }
          void this.router.navigate(['/research-studio', r.data.studyId], {
            // The new study's copied feature is checked first (Target is no longer Feature studio's default).
            queryParams: { tab: 'featureStudio', section: 'diagnostics' },
          });
        },
        error: (e: unknown) => {
          this.busy.set(null);
          this.failure.set(writeFailure(e, 'The study was not created.').message);
        },
      });
  }
}

/** Whether a failure is the engine's own refusal (it answered) rather than a lost request (outcome unknown). */
function engineAnswered(e: unknown): boolean {
  return (
    e instanceof ApiError || (e instanceof HttpErrorResponse && e.status >= 400 && e.status < 500)
  );
}
