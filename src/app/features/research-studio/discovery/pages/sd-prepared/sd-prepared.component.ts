import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RkPageShellComponent, RkSectionComponent } from '@shared/components/research-kit';
import { reasonProblem } from '@features/research-studio/model/panel-state';

import {
  MAX_FILE_BYTES,
  NO_GRANTS,
  REFUSE,
  aftermath,
  blocks,
  buttonOf,
  grantState,
  grantsUnknown,
  hasEnded,
  hashGroups,
  isOpenGrant,
  lengthText,
  loadPrepared,
  localText,
  outcomeOf,
  policyReadBack,
  revokeOutcome,
  summaryOf,
  utcMs,
  utcText,
  type ConfirmationGrant,
  type Facts,
  type LoadedFile,
  type Outcome,
  type PolicyFacts,
  type Read,
  type Rows,
} from '../../model/sd-prepared';
import { SdPreparedApiService } from '../../services/sd-prepared-api.service';

/** What was sent, for the answer's line: the button is off from the press until a file is loaded again. */
interface Sent {
  at: number;
  hash: string;
  outcome: Outcome | null;
  /** The research settings as they were read before a switch was sent. */
  before?: PolicyFacts;
}

const TICK_MS = 15_000;

/**
 * Prepared request (`/research-studio/discover/prepared-request`; needs intel.admin AND sd.campaign). The owner loads a
 * file somebody prepared — a design record, a confirmation grant, a campaign or the research switch —, compares its
 * check code (SHA-256), reads it in plain
 * words and sends it. The file leaves byte for byte; nothing in it can be edited here; one press is one request; an
 * answer nobody can read is shown as unknown, never as done or refused. Every text of the file or the engine is
 * interpolated, never bound as HTML.
 */
@Component({
  selector: 'app-sd-prepared',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, RkPageShellComponent, RkSectionComponent],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  styles: [
    `
      .hash {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        max-width: 420px;
        font-family: var(--font-mono, monospace);
        font-size: 15px;
      }
      .facts {
        margin: 0;
        display: grid;
        grid-template-columns: minmax(130px, 240px) minmax(0, 1fr);
        gap: 8px 16px;
      }
      .facts dt {
        color: var(--text-secondary);
      }
      .facts dd {
        margin: 0;
        overflow-wrap: anywhere;
        white-space: pre-line;
      }
      .facts .warn {
        font-weight: 600;
      }
      /* On a phone the label stands above its text: side by side the text had 75px. */
      @media (max-width: 640px) {
        .facts {
          grid-template-columns: minmax(0, 1fr);
          gap: 2px;
        }
        .facts dd {
          margin-bottom: 10px;
        }
      }
      .from {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .file {
        max-height: 420px;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      /* A table cell may break any word; the button's must stay whole, and the table scrolls. */
      .whole {
        white-space: nowrap;
      }
      .check {
        display: block;
        margin: 10px 0;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Strategy discovery"
      title="Send a prepared request"
      testId="sd-prepared"
    >
      <p rkLede class="lede">
        Someone prepared a file for you and gave you its check code, a code that changes when the
        file changes. Load the file, compare the check code, read the summary, then send it. The
        file is sent exactly as it is. Nothing in it can be changed here.
      </p>

      <rk-section title="1. Choose the file" testId="sd-p-file">
        <!-- The browser's own field is emptied after every choice, so it would say "No file chosen" beside a loaded file. -->
        <input
          #picker
          type="file"
          hidden
          accept=".json,application/json"
          aria-label="Prepared file"
          [disabled]="sending()"
          (change)="choose($event)"
          data-testid="sd-p-choose"
        />
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="sending()"
          (click)="picker.click()"
          data-testid="sd-p-pick"
        >
          {{ file() ? 'Choose another file' : 'Choose the file' }}
        </button>
        <p class="side">
          A .json file of at most 256 KB. It stays in your browser until you press the button.
        </p>
        @if (file(); as f) {
          <p class="side" data-testid="sd-p-name">{{ f.name }}, {{ f.size }} bytes</p>
          @if (f.hash) {
            <p class="lbl">Check code of this file</p>
            <code class="hash" data-testid="sd-p-hash">
              @for (g of groups(); track $index) {
                <span>{{ g }}</span>
              }
            </code>
          }
          @if (f.refusal; as why) {
            <p class="notice notice--bad" role="alert" data-testid="sd-p-refusal">
              <span>{{ why }} Nothing was sent.</span>
            </p>
          }
          @if (f.text !== null) {
            <details data-testid="sd-p-text">
              <summary>Show the full text of the file</summary>
              <pre class="file">{{ f.text }}</pre>
            </details>
          }
        }
      </rk-section>

      @if (summary(); as s) {
        <rk-section [title]="'2. Read it: ' + s.heading" testId="sd-p-summary">
          <p class="m0">{{ s.intro }}</p>
          <p class="side">
            Lines marked "from the engine" were read just now. All other lines come from the file.
          </p>
          <dl class="facts">
            @for (r of s.rows; track r.label) {
              <dt>{{ r.label }}</dt>
              <dd [class.warn]="r.warn">
                @for (line of r.lines; track $index) {
                  <div>{{ line }}</div>
                }
                @if (r.engine) {
                  <span class="from">from the engine</span>
                }
              </dd>
            }
          </dl>
          @if (s.details.length) {
            <details data-testid="sd-p-details">
              <summary>Details for the team</summary>
              <dl class="facts">
                @for (r of s.details; track r.label) {
                  <dt>{{ r.label }}</dt>
                  <dd>
                    @for (line of r.lines; track $index) {
                      <div>{{ line }}</div>
                    }
                  </dd>
                }
              </dl>
            </details>
          }
        </rk-section>

        <rk-section title="3. Send it" testId="sd-p-send">
          <dl class="facts" data-testid="sd-p-who">
            <dt>Signed in as</dt>
            <dd>{{ person() ?? 'not known' }}</dd>
            <dt>Organisation</dt>
            <dd>{{ organisation() ?? 'none selected' }}</dd>
          </dl>
          @if (!offered()) {
            <p class="notice notice--warn" role="status" data-testid="sd-p-no-grants">
              <span>{{ noGrantsText }}</span>
            </p>
          } @else {
            @if (!sent()) {
              @if (!facts()) {
                <p class="side" role="status">Reading from the engine…</p>
              } @else if (blocked().length) {
                <div class="notice notice--warn" role="status" data-testid="sd-p-blocked">
                  <div>
                    <strong>The button is off.</strong>
                    @for (why of blocked(); track why) {
                      <div>{{ why }}</div>
                    }
                    <button
                      type="button"
                      class="btn btn-sm"
                      [disabled]="checking()"
                      (click)="check()"
                      data-testid="sd-p-check"
                    >
                      Read the state again
                    </button>
                  </div>
                </div>
              }
            }
            <label class="check">
              <input
                type="checkbox"
                [ngModel]="compared()"
                (ngModelChange)="compared.set($event)"
                [disabled]="!!sent()"
                data-testid="sd-p-compared"
              />
              I compared the check code with the one I was given.
            </label>
            <button
              type="button"
              class="btn btn-primary"
              [disabled]="!ready()"
              (click)="send()"
              data-testid="sd-p-press"
            >
              {{ sending() ? 'Sending…' : button() }}
            </button>
          }
          @if (sent(); as x) {
            @if (x.outcome; as o) {
              <div
                class="notice"
                [class]="'notice notice--' + (readBack()?.good === false ? 'bad' : tone(o))"
                role="alert"
                data-testid="sd-p-outcome"
              >
                <div>
                  <strong>{{ o.headline }}</strong>
                  @for (line of o.advice; track line) {
                    <div>{{ line }}</div>
                  }
                  @if (o.engine.length) {
                    <div>The engine says:</div>
                    @for (line of o.engine; track line) {
                      <div data-testid="sd-p-engine">{{ line }}</div>
                    }
                  }
                  @if (o.checks?.length) {
                    <div>The engine's own checks, in its own words:</div>
                    @for (line of o.checks; track $index) {
                      <div data-testid="sd-p-check-line">{{ line }}</div>
                    }
                  }
                  @if (o.kind === 'unknown') {
                    <div data-testid="sd-p-aftermath">
                      {{ after() ?? 'Reading the list from the engine…' }}
                    </div>
                  }
                  @if (x.before && o.kind === 'done') {
                    <div data-testid="sd-p-readback">
                      @if (readBack(); as b) {
                        @for (line of b.lines; track $index) {
                          <div>{{ line }}</div>
                        }
                      } @else {
                        Reading the settings again…
                      }
                    </div>
                  }
                  <div class="from">
                    Sent {{ utc(x.at) }} ({{ local(x.at) }}). Check code of the file:
                    {{ codeText(x.hash) }}
                  </div>
                </div>
              </div>
            } @else {
              <p class="side" role="status"
                >Sent once. Waiting for the answer. Stay on this page.</p
              >
            }
          }
        </rk-section>
      }

      <rk-section title="Open permissions" testId="sd-p-grants">
        @if (noGrants()) {
          <p class="m0" data-testid="sd-p-grants-unknown">{{ noGrantsText }}</p>
        } @else if (list(); as l) {
          @if (l.ok) {
            @if (openGrants().length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Open permissions">
                <table class="rk-table">
                  <thead>
                    <tr>
                      <th scope="col">Permission</th>
                      <th scope="col">Work order for the AI agents (mandate)</th>
                      <th scope="col">State</th>
                      <th scope="col">Valid until</th>
                      <th scope="col">Campaign that holds it</th>
                      <th scope="col"><span class="sr-only">Withdraw</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (g of openGrants(); track g.grantId) {
                      <tr [attr.data-testid]="'sd-p-grant-' + g.grantId">
                        <th scope="row">{{ g.grantId }}</th>
                        <td>{{ g.mandateId }}</td>
                        <td>{{ stateOf(g) }}</td>
                        <td>{{ untilOf(g) }}</td>
                        <td>{{ holderOf(g) }}</td>
                        <td>
                          <button
                            type="button"
                            class="btn btn-sm whole"
                            [disabled]="revokeOff()"
                            (click)="ask(g.grantId)"
                            [attr.data-testid]="'sd-p-revoke-' + g.grantId"
                          >
                            Withdraw
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="m0">There is no open permission.</p>
            }
            @if (!l.data.complete) {
              <p class="side">Only the newest 200 permissions were read. There are older ones.</p>
            }
          } @else {
            <p class="notice notice--warn" role="status" data-testid="sd-p-grants-failed">
              <span
                >The list of permissions could not be read.
                {{ l.why ? 'The engine says: ' + l.why : '' }}</span
              >
            </p>
          }
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="revoking() !== null"
            (click)="readGrants()"
            data-testid="sd-p-reread"
          >
            Read the list again
          </button>
        } @else {
          <p class="side" role="status">Reading the list…</p>
        }

        @if (asked(); as id) {
          <div class="notice notice--warn" data-testid="sd-p-revoke-ask">
            <div>
              <strong>Withdraw permission {{ id }}?</strong>
              <div>
                This cannot be undone. A campaign that holds this permission can no longer use it
                for its final test. If it has not made its first attempt, it ends. If it has, it
                goes on searching and then waits for a new permission, which only you can give.
              </div>
              <label
                >Reason
                <textarea
                  class="input"
                  rows="2"
                  [ngModel]="reason()"
                  (ngModelChange)="reason.set($event)"
                  data-testid="sd-p-reason"
                ></textarea>
              </label>
              @if (reason() && reasonWhy(); as why) {
                <div class="side">{{ why }}</div>
              }
              <div class="toolbar">
                <button
                  type="button"
                  class="btn btn-sm btn-destructive"
                  [disabled]="!!reasonWhy() || revokeOff()"
                  (click)="revoke(id)"
                  data-testid="sd-p-revoke-yes"
                >
                  Yes, withdraw permission {{ id }}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="asked.set(null)"
                  data-testid="sd-p-revoke-no"
                >
                  No, keep it
                </button>
              </div>
            </div>
          </div>
        }
        @if (revoking(); as id) {
          <p class="side" role="status">
            Withdrawing permission {{ id }}. Sent once. Waiting for the answer.
          </p>
        }
        @if (revoked(); as o) {
          <div
            class="notice"
            [class]="'notice notice--' + tone(o)"
            role="alert"
            data-testid="sd-p-revoke-outcome"
          >
            <div>
              <strong>{{ o.headline }}</strong>
              @for (line of o.advice; track line) {
                <div>{{ line }}</div>
              }
              @if (o.engine.length) {
                <div>The engine says:</div>
                @for (line of o.engine; track line) {
                  <div>{{ line }}</div>
                }
              }
              @if (o.kind === 'unknown') {
                <div>Read the list again and look whether the permission is still open.</div>
              }
            </div>
          </div>
        }
      </rk-section>

      <p class="side"><a routerLink="/research-studio/discover">Back to Start</a></p>
    </rk-page-shell>
  `,
})
export class SdPreparedPageComponent {
  private readonly api = inject(SdPreparedApiService);
  private readonly auth = inject(AuthService);

  readonly noGrantsText = NO_GRANTS;
  readonly utc = utcText;
  readonly local = localText;
  readonly codeText = (hash: string) => hashGroups(hash).join(' ');

  private readonly now = signal(Date.now());
  readonly file = signal<LoadedFile | null>(null);
  readonly facts = signal<Facts | null>(null);
  readonly checking = signal(false);
  readonly compared = signal(false);
  readonly sent = signal<Sent | null>(null);
  /** Grows with every file and every check: an answer that belongs to an earlier one is dropped. */
  private round = 0;
  private destroyed = false;

  readonly list = signal<Read<Rows<ConfirmationGrant>> | null>(null);
  readonly asked = signal<number | null>(null);
  readonly reason = signal('');
  readonly revoking = signal<number | null>(null);
  readonly revoked = signal<Outcome | null>(null);

  readonly request = computed(() => this.file()?.request ?? null);
  readonly groups = computed(() => hashGroups(this.file()?.hash ?? ''));
  readonly summary = computed(() => {
    const r = this.request();
    return r ? summaryOf(r, this.facts() ?? {}, this.now()) : null;
  });
  readonly button = computed(() => {
    const r = this.request();
    return r ? buttonOf(r) : '';
  });

  readonly person = computed(() => {
    const u = this.auth.user();
    if (!u) return null;
    const name = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim();
    const other = this.auth.impersonation();
    const who = [name, u.email].filter(Boolean).join(', ') || null;
    return who && other
      ? `${who} (opened by ${other.actorName}, not signed in as themselves)`
      : who;
  });
  /** Without an organisation session the console always acts in House. */
  readonly organisation = computed(() => {
    const name = this.auth.mode === 'bff' ? (this.auth.activeTenant()?.name ?? null) : 'House';
    return name === 'House' ? 'House (the platform’s own organisation)' : name;
  });

  readonly noGrants = computed(() => {
    const l = this.list();
    return (!!l && !l.ok && l.noRoute) || grantsUnknown(this.facts());
  });
  /** No box and no button for a grant or a campaign while the engine has no grants; an answer stays visible. */
  readonly offered = computed(() => {
    const kind = this.request()?.kind;
    return kind === 'design' || kind === 'policy' || !this.noGrants();
  });
  readonly sending = computed(() => {
    const s = this.sent();
    return !!s && s.outcome === null;
  });
  readonly blocked = computed(() => {
    const r = this.request();
    const f = this.facts();
    if (!r || !f) return [];
    const out = blocks(r, f, this.now());
    if (!this.person()) out.push('It is not known who is signed in.');
    if (!this.organisation()) out.push('No organisation is selected.');
    return out;
  });
  readonly ready = computed(
    () =>
      !!this.request() &&
      !!this.facts() &&
      !this.checking() &&
      this.offered() &&
      !this.sent() &&
      this.compared() &&
      this.blocked().length === 0,
  );
  readonly after = computed(() => {
    const r = this.request();
    const f = this.facts();
    return r && f ? aftermath(r, f, this.now()) : null;
  });

  /** After a switch: every other setting compared with what was read before it. Null while it is read. */
  readonly readBack = computed(() => {
    const before = this.sent()?.before;
    const r = this.request();
    return before && r ? policyReadBack(before, this.facts()?.policy, r.body) : null;
  });

  readonly openGrants = computed(() => {
    const l = this.list();
    return l?.ok ? l.data.rows.filter((g) => isOpenGrant(g, this.now())) : [];
  });
  readonly reasonWhy = computed(() => reasonProblem(this.reason()));
  /** While a revoke runs, and after one whose outcome is unknown until the list was read again. */
  readonly revokeOff = computed(
    () => this.revoking() !== null || this.revoked()?.kind === 'unknown',
  );

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      this.destroyed = true;
      this.round++;
    });
    this.readGrants();
  }

  // ── loading ──

  choose(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0];
    if (!chosen || this.sending()) return;
    this.forget();
    const mine = ++this.round;
    if (chosen.size > MAX_FILE_BYTES) {
      this.file.set(refused(chosen, REFUSE.size));
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (mine !== this.round) return;
      this.load(chosen.name, new Uint8Array(reader.result as ArrayBuffer));
    };
    reader.onerror = () => {
      if (mine === this.round) this.file.set(refused(chosen, REFUSE.unreadable));
    };
    reader.readAsArrayBuffer(chosen);
    // The same file can be chosen again: without this the browser reports no change.
    input.value = '';
  }

  private forget(): void {
    this.file.set(null);
    this.facts.set(null);
    this.checking.set(false);
    this.compared.set(false);
    this.sent.set(null);
  }

  private load(name: string, bytes: Uint8Array): void {
    this.now.set(Date.now());
    const f = loadPrepared(name, bytes, this.now());
    const kind = f.request?.kind;
    const noRight =
      kind === 'design' && !this.auth.hasPermission(Permission.IntelRegister)
        ? REFUSE.noRegister
        : kind === 'policy' && !this.auth.hasPermission(Permission.IntelMandate)
          ? REFUSE.noMandate
          : null;
    if (noRight) {
      this.file.set({ ...f, request: null, refusal: noRight });
      return;
    }
    this.file.set(f);
    this.check();
  }

  /** Reads what the request is checked against, afresh: at every load, on demand and after an unknown outcome. */
  check(): void {
    const r = this.request();
    if (!r) return;
    const mine = ++this.round;
    this.checking.set(true);
    this.api.facts(r).subscribe((f) => {
      if (mine !== this.round) return;
      this.now.set(Date.now());
      this.facts.set(f);
      this.checking.set(false);
    });
  }

  // ── sending ──

  send(): void {
    this.now.set(Date.now());
    const r = this.request();
    const f = this.file();
    if (!r || !f || !this.ready()) return;
    // Set before the request leaves: a second press finds the button off.
    const policy = this.facts()?.policy;
    const before = policy?.ok ? { before: policy.data } : {};
    this.sent.set({ at: this.now(), hash: f.hash, outcome: null, ...before });
    // Not tied to the page's life: leaving the page must not cut a request that is on its way.
    this.api.send(r).subscribe((answer) => {
      if (this.destroyed) return;
      const outcome = outcomeOf(r.kind, answer, r.body);
      this.sent.update((s) => (s ? { ...s, outcome } : s));
      if (outcome.kind === 'unknown' || (r.kind === 'policy' && outcome.kind === 'done')) {
        this.facts.set(null);
        this.check();
      }
      if (r.kind === 'grant' || r.kind === 'commission') this.readGrants();
    });
  }

  tone(o: Outcome): string {
    if (o.problem || o.kind === 'unknown' || o.kind === 'stopped') return 'bad';
    return o.kind === 'done' ? 'ok' : 'warn';
  }

  // ── open grants ──

  readGrants(): void {
    this.api.grants().subscribe((l) => {
      this.now.set(Date.now());
      this.list.set(l);
      if (l.ok && this.revoked()?.kind === 'unknown') this.revoked.set(null);
    });
  }

  stateOf = (g: ConfirmationGrant) => grantState(g.status);
  untilOf(g: ConfirmationGrant): string {
    const ms = utcMs(g.expiresAtUtc);
    if (ms === null || hasEnded(g.expiresAtUtc, this.now())) return 'over';
    return `${utcText(ms)} (${lengthText((ms - this.now()) / 1000, 2)} left)`;
  }
  holderOf(g: ConfirmationGrant): string {
    if (g.heldCampaignId !== null) return `campaign ${g.heldCampaignId}`;
    return g.campaignWithheld ? 'a campaign you may not see' : 'none';
  }

  ask(grantId: number): void {
    this.reason.set('');
    this.revoked.set(null);
    this.asked.set(grantId);
  }

  revoke(grantId: number): void {
    if (this.revokeOff() || this.reasonWhy() || this.asked() !== grantId) return;
    this.asked.set(null);
    this.revoking.set(grantId);
    this.api.revoke(grantId, this.reason().trim()).subscribe((answer) => {
      if (this.destroyed) return;
      const outcome = revokeOutcome(grantId, answer);
      this.revoking.set(null);
      this.revoked.set(outcome);
      // After an unknown outcome the person reads the list: that press also turns Withdraw on again.
      if (outcome.kind === 'unknown') return;
      this.readGrants();
      if (!this.sent()) this.check();
    });
  }
}

function refused(f: File, refusal: string): LoadedFile {
  return { name: f.name, size: f.size, hash: '', text: null, request: null, refusal };
}
