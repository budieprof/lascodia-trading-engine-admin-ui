import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  TypedConfirmComponent,
  typedMatches,
} from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { sealCascade, sealProblems, sealedItemRoute } from '../../model/ri-judgment';
import { isVersionConflict } from '../../model/ri-logic';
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

/** Readable words for the sealing kinds (the engine's camelCase names stay the values). */
const KIND_LABEL: Record<string, string> = {
  question: 'Question',
  finding: 'Finding',
  descriptor: 'Descriptor',
  import: 'Import candidate',
  benchmarkCase: 'Benchmark case',
};

/**
 * Evaluation sealing (RI-8, FR-26; `intel.admin`, route-guarded). A sealed record — question, finding, descriptor,
 * import candidate — is invisible to every agent path and to every person without intel.admin: removed before
 * retrieval, from lists, counts, related work, search and realtime pushes. Sealing cascades (a question seals its
 * findings and descriptors; an import what it materialised). Benchmark cases are always sealed (listed, never unsealed).
 * Both directions are consequential: a reason (kept by the engine) and the typed word (SEAL / UNSEAL); the engine answers
 * how many rows changed. The counts on this page are of the rows the engine sent THIS admin — never shown elsewhere.
 * `?kind&id` pre-fills the seal form (descriptor and question pages link here).
 */
@Component({
  selector: 'app-ri-sealing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tools,
      .form {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }
      .tools label,
      .form label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .form .input[type='number'] {
        width: 10ch;
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .title {
        min-width: 200px;
        overflow-wrap: anywhere;
      }
      .reason {
        min-width: 180px;
        max-width: 48ch;
        overflow-wrap: anywhere;
      }
      .note {
        margin: 8px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .notice__g {
        font-size: 10px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Evaluation sealing · intel.admin"
      title="Evaluation sealing"
      [kpis]="kpis()"
      kpiLabel="Sealed records"
      [asOf]="readAt()"
      source="sealing/list (rows sent to you as intel.admin)"
      testId="ri-sealing-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
      </ng-container>
      <p rkLede class="lede">
        Sealed records are invisible to agents and to people without intel.admin — in lists, counts,
        related work, search and live updates. Research seals benchmark cases on its own; sealing
        anything else is optional.
      </p>
      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-sealing-notice"
          >
            <span class="notice__g" aria-hidden="true">{{
              n.tone === 'ok' ? '●' : n.tone === 'bad' ? '■' : '▲'
            }}</span>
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
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
      </ng-container>

      <rk-section
        title="Seal a record"
        hint="Name the record; the confirmation says what is sealed with it."
      >
        <form
          class="form"
          (submit)="$event.preventDefault(); openSeal()"
          aria-label="Seal a record"
        >
          <label>
            Kind
            <select
              class="input"
              name="sealKind"
              [ngModel]="newKind()"
              (ngModelChange)="newKind.set($event)"
              data-testid="ri-sealing-new-kind"
            >
              @for (k of sealKinds; track k) {
                <option [value]="k">{{ kindLabel(k) }}</option>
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
            class="btn btn-sm btn-primary"
            [disabled]="!validNewId()"
            data-testid="ri-sealing-new-open"
          >
            Seal…
          </button>
          @if (validNewId() && newRoute(); as r) {
            <a [routerLink]="r" data-testid="ri-sealing-new-check"
              >Open {{ kindLabel(newKind()).toLowerCase() }} #{{ newId() }} to check it first</a
            >
          }
        </form>
        <p class="note">
          The title is not looked up here: open the record to check it before sealing. Unsealing
          restores its visibility.
        </p>
      </rk-section>

      <rk-section
        title="Sealed records"
        [count]="rows().length"
        countNoun="records"
        hint="Held out for honest evaluation. They contribute to no rank, count, link or live update elsewhere."
        [flush]="rows().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Kind
            <select
              class="input"
              [ngModel]="kind()"
              (ngModelChange)="kind.set($event); load()"
              data-testid="ri-sealing-kind"
            >
              <option value="">Every kind</option>
              @for (k of listKinds; track k) {
                <option [value]="k">{{ kindLabel(k) }}</option>
              }
            </select>
          </label>
        </div>
        @if (state().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="4" label="Loading the sealed records…" />
          </div>
        } @else {
          <rk-state
            [panel]="state()"
            [compact]="true"
            permission="intel.admin"
            why="the sealed list is shown only to those who may see sealed material"
            emptyText="Nothing is sealed."
            (retry)="load()"
          />
        }
        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Sealed records table">
            <table class="rk-table" data-testid="ri-sealing-table">
              <caption class="sr-only"> Records sealed for evaluation </caption>
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Title</th>
                  <th scope="col">Sealed (UTC)</th>
                  <th scope="col">By</th>
                  <th scope="col">Reason</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (s of rows(); track s.kind + s.id) {
                  <tr [attr.data-testid]="'ri-sealing-row-' + s.kind + '-' + s.id">
                    <th scope="row" class="nowrap">
                      <span class="sub">{{ kindLabel(s.kind) }}</span>
                      @if (route(s); as link) {
                        <a [routerLink]="link">#{{ s.id }}</a>
                      } @else {
                        #{{ s.id }}
                      }
                    </th>
                    <td class="title">{{ s.title }}</td>
                    <td class="nowrap">{{
                      s.sealedAtUtc ? stamp(s.sealedAtUtc) : 'not recorded'
                    }}</td>
                    <td>{{ s.sealedBy ?? 'not recorded' }}</td>
                    <td class="reason">{{ s.sealReason ?? 'no reason recorded' }}</td>
                    <td>
                      @if (unsealable(s)) {
                        <button
                          type="button"
                          class="btn btn-sm"
                          [attr.data-testid]="'ri-sealing-unseal-' + s.kind + '-' + s.id"
                          (click)="openUnseal(s)"
                        >
                          Unseal<span class="sr-only"> {{ s.kind }} #{{ s.id }}</span
                          >…
                        </button>
                      } @else {
                        <rk-chip tone="neutral" label="always sealed" size="sm" />
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </rk-section>
    </rk-page-shell>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="pending()?.seal ? 'Seal for evaluation' : 'Unseal'"
      [message]="dialogMessage()"
      [confirmLabel]="pending()?.seal ? 'Seal' : 'Unseal'"
      tone="danger"
      [max]="500"
      [problems]="dialogProblems()"
      [blocked]="typedBlocked()"
      [focusCancel]="true"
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
  readonly rows = computed(() => this.state().data ?? []);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

  readonly newKind = signal<SealKind>('question');
  readonly newId = signal<number | null>(null);
  readonly validNewId = computed(() => {
    const n = Number(this.newId());
    return Number.isInteger(n) && n > 0;
  });
  readonly newRoute = computed(() => sealedItemRoute(this.newKind(), Number(this.newId())));

  readonly pending = signal<Pending | null>(null);
  readonly typed = signal('');
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typedWord = computed(() => (this.pending()?.seal ? 'SEAL' : 'UNSEAL'));
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    const what = `${p.kind} #${p.id}${p.title ? ` (“${p.title}”)` : ' (title not looked up)'}`;
    return p.seal
      ? `Seal ${what} for evaluation: ${sealCascade(p.kind)}. Agents stop seeing it at their next step; people without intel.admin no longer see it anywhere. Nothing is deleted; unsealing restores it.`
      : `Unseal ${what}: it becomes visible to agents and to everyone who can read it again. Its content does not change; sealing it again is possible.`;
  });
  /** The confirm stays disabled until the word is typed — without an error on opening. */
  readonly typedBlocked = computed(
    () => !!this.pending() && !typedMatches(this.typed(), this.typedWord()),
  );
  readonly dialogProblems = computed(() => {
    const p = this.pending();
    if (!p) return [];
    const out = sealProblems(p.seal, p.kind, p.id, 'placeholder').filter(
      (x) => !x.startsWith('Say why') && !x.startsWith('The reason'),
    );
    if (this.typed().trim() !== '' && !typedMatches(this.typed(), this.typedWord()))
      out.push(`Type ${this.typedWord()} to confirm.`);
    return out;
  });

  /** Counts of the rows the engine sent this admin (by kind) — never derived for anyone else. */
  readonly kpis = computed<RkKpi[]>(() => {
    const rs = this.state().data;
    const of = (k: string) => (rs ? rs.filter((r) => r.kind === k).length : null);
    const scope = this.kind()
      ? `listing ${this.kindLabel(this.kind()).toLowerCase()} only`
      : 'every kind';
    return [
      {
        label: 'Sealed records',
        value: rs ? rs.length : null,
        caption: scope,
        testId: 'ri-sealing-kpi-total',
      },
      ...SEALED_LIST_KINDS.map((k) => ({
        label: this.kindLabel(k),
        value: of(k),
        caption: k === 'benchmarkCase' ? 'always sealed' : 'sealed',
      })),
    ];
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

  kindLabel(k: string): string {
    return KIND_LABEL[k] ?? k;
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  route(s: ResearchSealedItem): string | null {
    return sealedItemRoute(s.kind, s.id);
  }

  unsealable(s: ResearchSealedItem): boolean {
    return (SEAL_KINDS as readonly string[]).includes(s.kind);
  }

  load(quiet = false): void {
    if (!quiet) this.refreshError.set(null);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api.sealed(this.kind() || null).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The sealed records could not be read.');
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) {
          this.refreshError.set(s.message ?? 'The sealed records could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        const s = failureState<ResearchSealedItem[]>(e, 'The sealed records could not be read.');
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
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
          const msg = r.message ?? 'The change was refused.';
          if (isVersionConflict(r.responseCode, msg)) {
            this.pending.set(null);
            this.notice.set({
              tone: 'warn',
              text: `It changed meanwhile (${msg}). Re-read — check and try again.`,
            });
            this.load();
            return;
          }
          this.dialogError.set(
            r.responseCode === '-14'
              ? `${msg} — this ${p.kind} is hidden from you or does not exist.`
              : msg,
          );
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
