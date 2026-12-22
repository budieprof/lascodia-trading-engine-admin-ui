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
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  TypedConfirmComponent,
  typedMatches,
} from '@shared/components/typed-confirm/typed-confirm.component';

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
import { sealCascade, sealProblems, sealedItemRoute } from '../../model/ri-judgment';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  SEALED_LIST_KINDS,
  SEAL_KINDS,
  type ResearchSealedItem,
  type SealKind,
} from '../../types/ri-judgment.types';

interface Pending {
  seal: boolean;
  kind: SealKind;
  id: number;
  title: string | null;
}

/**
 * Evaluation sealing (RI-8, FR-26; `intel.admin`, route-guarded). A sealed record — question, finding, descriptor,
 * import candidate — is invisible to every agent path and to every person without intel.admin: removed before
 * retrieval, from lists, counts, related work, search and realtime pushes. Sealing cascades (a question seals its
 * findings and descriptors; an import what it materialised). Benchmark cases are always sealed (listed, never unsealed).
 * Both directions are consequential: a reason and the typed word (SEAL / UNSEAL); the engine answers how many rows changed.
 */
@Component({
  selector: 'app-ri-sealing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-sealing-notice"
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

    <section class="panel" aria-labelledby="ri-sealing-h">
      <div class="panel__head">
        <h2 id="ri-sealing-h">Evaluation sealing</h2>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
      </div>
      <p class="muted small">
        Records held out for honest evaluation. Agents never see them; people see them only with
        intel.admin, marked. They contribute to no rank, count, link or live update elsewhere.
      </p>
      <div class="filters">
        <label>
          Kind
          <select
            [ngModel]="kind()"
            (ngModelChange)="kind.set($event); load()"
            data-testid="ri-sealing-kind"
          >
            <option value="">Every kind</option>
            @for (k of listKinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
      </div>
      <app-rs-panel-state [state]="state()" emptyText="Nothing is sealed." (retry)="load()" />
      @if (state().data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-sealing-table">
            <caption class="sr-only">
              Records sealed for evaluation
            </caption>
            <thead>
              <tr>
                <th scope="col">Record</th>
                <th scope="col">Sealed</th>
                <th scope="col">Reason</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (s of state().data!; track s.kind + s.id) {
                <tr [attr.data-testid]="'ri-sealing-row-' + s.kind + '-' + s.id">
                  <th scope="row" class="clip">
                    @if (route(s); as link) {
                      <a [routerLink]="link">{{ s.kind }} #{{ s.id }}</a>
                    } @else {
                      {{ s.kind }} #{{ s.id }}
                    }
                    <div>{{ s.title }}</div>
                  </th>
                  <td class="small">
                    {{ s.sealedAtUtc ? (s.sealedAtUtc | date: 'd MMM y, HH:mm') : '—' }}
                    <div class="muted">{{ s.sealedBy ?? '' }}</div>
                  </td>
                  <td class="small clip">{{ s.sealReason ?? '—' }}</td>
                  <td>
                    @if (unsealable(s)) {
                      <button
                        type="button"
                        class="btn btn-sm"
                        [attr.data-testid]="'ri-sealing-unseal-' + s.kind + '-' + s.id"
                        (click)="openUnseal(s)"
                      >
                        Unseal {{ s.kind }} #{{ s.id }}…
                      </button>
                    } @else {
                      <span class="muted small">always sealed</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-sealing-new-h">
      <h2 id="ri-sealing-new-h">Seal a record</h2>
      <form
        class="filters"
        (submit)="$event.preventDefault(); openSeal()"
        aria-label="Seal a record"
      >
        <label>
          Kind
          <select
            name="sealKind"
            [ngModel]="newKind()"
            (ngModelChange)="newKind.set($event)"
            data-testid="ri-sealing-new-kind"
          >
            @for (k of sealKinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label>
          Record id
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            name="sealId"
            [ngModel]="newId()"
            (ngModelChange)="newId.set($event)"
            data-testid="ri-sealing-new-id"
          />
        </label>
        <button
          type="submit"
          class="btn"
          [disabled]="!validNewId()"
          data-testid="ri-sealing-new-open"
        >
          Seal…
        </button>
      </form>
    </section>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="pending()?.seal ? 'Seal for evaluation' : 'Unseal'"
      [message]="dialogMessage()"
      [confirmLabel]="pending()?.seal ? 'Seal' : 'Unseal'"
      tone="danger"
      [max]="500"
      [problems]="dialogProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="close()"
    >
      <app-typed-confirm [word]="typedWord()" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class RiSealingPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly route_ = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly listKinds = SEALED_LIST_KINDS;
  readonly sealKinds = SEAL_KINDS;

  readonly kind = signal('');
  readonly state = signal<PanelState<ResearchSealedItem[]>>(IDLE);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly newKind = signal<SealKind>('question');
  readonly newId = signal<number | null>(null);
  readonly validNewId = computed(() => {
    const n = Number(this.newId());
    return Number.isInteger(n) && n > 0;
  });

  readonly pending = signal<Pending | null>(null);
  readonly typed = signal('');
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typedWord = computed(() => (this.pending()?.seal ? 'SEAL' : 'UNSEAL'));
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    const what = `${p.kind} #${p.id}${p.title ? ` (“${p.title}”)` : ''}`;
    return p.seal
      ? `Seal ${what} for evaluation: ${sealCascade(p.kind)}. Agents stop seeing it at their next step; people without intel.admin no longer see it anywhere.`
      : `Unseal ${what}: it becomes visible to agents and to everyone who can read it again.`;
  });
  readonly dialogProblems = computed(() => {
    const p = this.pending();
    if (!p) return [];
    const out = sealProblems(p.seal, p.kind, p.id, 'placeholder').filter(
      (x) => !x.startsWith('Say why') && !x.startsWith('The reason'),
    );
    if (!typedMatches(this.typed(), this.typedWord()))
      out.push(`Type ${this.typedWord()} to confirm.`);
    return out;
  });

  ngOnInit(): void {
    const qp = this.route_.snapshot.queryParamMap;
    const k = qp.get('kind');
    const id = Number(qp.get('id'));
    if (k && (SEAL_KINDS as readonly string[]).includes(k)) {
      this.newKind.set(k as SealKind);
      if (Number.isInteger(id) && id > 0) this.newId.set(id);
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('judgment').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  route(s: ResearchSealedItem): string | null {
    return sealedItemRoute(s.kind, s.id);
  }

  unsealable(s: ResearchSealedItem): boolean {
    return (SEAL_KINDS as readonly string[]).includes(s.kind);
  }

  load(quiet = false): void {
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api.sealed(this.kind() || null).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The sealed records could not be read.');
        if (quiet && s.status !== 'ready' && this.state().data) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.state().data) return;
        this.state.set(failureState(e, 'The sealed records could not be read.'));
      },
    });
  }

  openSeal(): void {
    if (!this.validNewId()) return;
    this.open({ seal: true, kind: this.newKind(), id: Number(this.newId()), title: null });
  }

  openUnseal(s: ResearchSealedItem): void {
    this.open({ seal: false, kind: s.kind as SealKind, id: s.id, title: s.title });
  }

  private open(p: Pending): void {
    this.typed.set('');
    this.dialogError.set(null);
    this.pending.set(p);
  }

  close(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.pending();
    if (!p) return;
    const problems = sealProblems(p.seal, p.kind, p.id, reason);
    if (problems.length || !typedMatches(this.typed(), this.typedWord())) {
      this.dialogError.set(problems[0] ?? `Type ${this.typedWord()} to confirm.`);
      return;
    }
    this.busy.set(true);
    this.dialogError.set(null);
    this.api.setSeal(p.seal, { kind: p.kind, id: p.id, reason: reason.trim() }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.pending.set(null);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          this.dialogError.set(r.message ?? 'The change was refused.');
          return;
        }
        this.pending.set(null);
        this.notice.set({
          tone: 'ok',
          text:
            r.message ?? `${r.data} record(s) ${p.seal ? 'sealed for evaluation' : 'unsealed'}.`,
        });
        this.newId.set(null);
        this.load(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e, 'The change was refused.').message);
      },
    });
  }
}
