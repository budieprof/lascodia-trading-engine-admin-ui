import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  bridgeCheck,
  bridgesOf,
  frozenTermsOf,
  interactionCheck,
  interactionsOf,
  nextObservationText,
  sufficiencyOf,
} from '../../model/pi-compare';
import { money, signedMoney, utc } from '../../model/pi-logic';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

/**
 * Roadmap P2 "compare from a frozen start" (engine feat/pi-p2): the FROZEN TERMS every alternative ran from and under (start
 * digest, balance, positions, pending orders, rule version, cut-off, cost key, objective version, each alternative's funding
 * source and collision priority — a path not run from them is listed and blocks the decision); the ACCOUNT BRIDGE per
 * alternative (Keep + candidates' gain + funding cost + displacement + residual = result; a residual other than 0 is flagged,
 * and the console re-adds the terms to the cent); the JOINT-REMOVAL interaction located decision by decision (never add the
 * single figures); and the evidence sufficiency behind each verdict. Read-only: a comparison never changes an account.
 */
@Component({
  selector: 'app-pi-p2-evidence',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-p2-frozen-h" data-testid="pi-p2-frozen">
      <h3 id="pi-p2-frozen-h">Frozen terms</h3>
      @if (frozen(); as f) {
        @let t = f.terms!;
        <p class="small">
          Every alternative ran from the same frozen start and under these terms ({{
            f.version ?? 'pi-frozen-terms/1'
          }}, digest <code data-testid="pi-p2-frozen-digest">{{ short(f.digest) }}</code>).
        </p>
        @if (t.problems?.length) {
          <div class="notice notice--bad small" role="alert" data-testid="pi-p2-frozen-problems">
            <span>
              <strong>Not run from the frozen terms — the decision is blocked:</strong>
              <ul>
                @for (p of t.problems; track $index) {
                  <li>{{ p }}</li>
                }
              </ul>
            </span>
          </div>
        }
        <dl class="kv">
          <dt>Frozen at (UTC)</dt>
          <dd>{{ utc(t.atUtc) }} · information cut-off {{ utc(t.informationCutoffUtc) }}</dd>
          <dt>Balance</dt>
          <dd>{{ money(t.balance, t.currency) }}</dd>
          <dt>Open positions · pending orders</dt>
          <dd>{{ t.positionKeys?.length ?? 0 }} · {{ t.pendingOrderKeys?.length ?? 0 }}</dd>
          <dt>Rule set · objective</dt>
          <dd>
            {{
              t.rulesVersion !== null && t.rulesVersion !== undefined
                ? 'v' + t.rulesVersion
                : 'none'
            }}
            ·
            {{
              t.objectiveVersion !== null && t.objectiveVersion !== undefined
                ? 'v' + t.objectiveVersion
                : 'derived'
            }}
          </dd>
          <dt>Cost model</dt>
          <dd>
            <code>{{ t.costModelKey }}</code>{{
              t.costModelIsAccounts ? " (the account's own)" : ''
            }}
          </dd>
          <dt>Start digest</dt>
          <dd>
            <code>{{ short(t.startStateDigest) }}</code>
          </dd>
        </dl>
        @if (t.alternatives?.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Terms per alternative">
            <table class="tbl" data-testid="pi-p2-frozen-alts">
              <caption class="sr-only">
                Each alternative's funding source and collision priority
              </caption>
              <thead>
                <tr>
                  <th scope="col">Alternative</th>
                  <th scope="col">Funding source</th>
                  <th scope="col">Collision priority</th>
                  <th scope="col">Start equity · rules · cost key</th>
                </tr>
              </thead>
              <tbody>
                @for (a of t.alternatives; track a.ordinal) {
                  <tr>
                    <th scope="row">
                      {{ a.label }} <span class="small muted">{{ a.role }}</span>
                    </th>
                    <td class="small">
                      {{ a.fundingDescription ?? a.fundingKind ?? '—'
                      }}{{ a.fundingCuts?.length ? ' (' + a.fundingCuts!.length + ' cut(s))' : '' }}
                    </td>
                    <td class="small">
                      <code>{{ priority(a.collisionPriority) }}</code>
                    </td>
                    <td class="small">
                      {{
                        a.startEquity !== null && a.startEquity !== undefined
                          ? money(a.startEquity, t.currency)
                          : 'not run'
                      }}
                      ·
                      {{
                        a.ruleSetVersion !== null && a.ruleSetVersion !== undefined
                          ? 'v' + a.ruleSetVersion
                          : '—'
                      }}
                      · {{ a.costModelKey ?? '—' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      } @else {
        <p class="small muted" data-testid="pi-p2-frozen-none">
          This comparison records no frozen terms (it predates them, or it is a list row): its paths
          are not proven to share one start.
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="pi-p2-bridge-h" data-testid="pi-p2-bridges">
      <h3 id="pi-p2-bridge-h">Account bridge</h3>
      <p class="small muted">
        Each total rebuilt from Keep: result = Keep + the candidates' gain + the funding cost + the
        displacement + a residual that must be 0.
      </p>
      @if (bridges().length) {
        <div
          class="tbl-wrap"
          tabindex="0"
          role="region"
          aria-label="Account bridge per alternative"
        >
          <table class="tbl">
            <caption class="sr-only">
              Account bridge per alternative, in the account's currency
            </caption>
            <thead>
              <tr>
                <th scope="col">Alternative</th>
                <th scope="col">Keep</th>
                <th scope="col">Candidates' gain</th>
                <th scope="col">Funding cost</th>
                <th scope="col">Displacement</th>
                <th scope="col">Residual</th>
                <th scope="col">Result (vs Keep)</th>
              </tr>
            </thead>
            <tbody>
              @for (b of bridges(); track b.ordinal) {
                @let k = check(b);
                <tr [attr.data-testid]="'pi-p2-bridge-' + b.ordinal" [class.flag]="!k.stands">
                  <th scope="row">
                    {{ b.alternative }}
                    <span class="small muted"
                      >{{ b.role }}{{ b.control ? ' · against ' + b.control : '' }}</span
                    >
                    @if (b.equation) {
                      <div class="small">
                        <code>{{ b.equation }}</code>
                      </div>
                    }
                  </th>
                  <td>{{ money(b.keep, currency()) }}</td>
                  <td>{{ signed(b.candidateGain, currency()) }}</td>
                  <td>{{ signed(b.fundingCost, currency()) }}</td>
                  <td>{{ signed(b.displacement, currency()) }}</td>
                  <td [attr.data-testid]="'pi-p2-bridge-residual-' + b.ordinal">
                    @if (k.stands) {
                      <span class="pill tone-ok">0 — rebuilt</span>
                    } @else {
                      <span class="pill tone-bad"
                        >{{ signed(b.residual, currency()) }} — does not stand</span
                      >
                    }
                  </td>
                  <td>
                    {{ money(b.result, currency()) }} ({{ signed(b.result - b.keep, currency()) }})
                  </td>
                </tr>
                @if (!k.stands) {
                  <tr>
                    <td
                      colspan="7"
                      class="small bad"
                      role="alert"
                      [attr.data-testid]="'pi-p2-bridge-problems-' + b.ordinal"
                    >
                      {{ k.problems.join('; ') }}
                    </td>
                  </tr>
                }
                @if (b.firstCollision || b.displacedTrades?.length) {
                  <tr>
                    <td colspan="7" class="small">
                      @if (b.firstCollision) {
                        First collision <code>{{ b.firstCollision }}</code>{{
                          b.firstCollisionAtUtc ? ' at ' + utc(b.firstCollisionAtUtc) : ''
                        }}.
                      }
                      @if (b.displacedTrades?.length) {
                        Displaced: <code>{{ b.displacedTrades!.join(', ') }}</code>.
                      }
                      @for (ch of b.chains ?? []; track $index) {
                        <div class="muted">Chain: {{ ch }}</div>
                      }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="small muted">
          No account bridge recorded (the comparison predates it or did not complete).
        </p>
      }
    </section>

    @if (interactions().length) {
      <section class="panel" aria-labelledby="pi-p2-joint-h" data-testid="pi-p2-interactions">
        <h3 id="pi-p2-joint-h">Joint removal: the interaction</h3>
        <p class="small muted">
          Removing members together is measured once. Never add the single-removal figures.
        </p>
        @for (i of interactions(); track i.jointGroupKey) {
          @let ic = icheck(i);
          <article
            class="panel"
            [attr.data-testid]="'pi-p2-joint-' + i.jointGroupKey"
            [attr.aria-label]="'Joint removal of ' + i.members.join(' and ')"
          >
            <h4>
              {{ i.members.join(' + ') }}
              <span class="pill" [class.tone-ok]="i.additive" [class.tone-warn]="!i.additive">{{
                i.additive ? 'additive' : 'non-additive'
              }}</span>
            </h4>
            <p class="small">{{ i.note }}</p>
            <dl class="kv">
              <dt>Joint removal effect</dt>
              <dd>{{ signed(i.jointRemovalEffect, currency()) }}</dd>
              <dt>Single removals</dt>
              <dd>
                @for (s of singles(i); track s.key) {
                  without {{ s.key }} {{ signed(s.value, currency()) }}{{ $last ? '' : ' · ' }}
                }
                (sum {{ signed(i.sumOfSingleRemovals, currency()) }})
              </dd>
              <dt>Interaction</dt>
              <dd>
                {{ signed(i.interaction, currency())
                }}{{ ic.totalAddsUp ? '' : ' (does not equal joint − Σ singles)' }}
              </dd>
              <dt>Unexplained</dt>
              <dd
                [class.bad]="ic.residualFlag"
                [attr.data-testid]="'pi-p2-joint-residual-' + i.jointGroupKey"
              >
                {{ signed(i.residual, currency())
                }}{{ ic.residualFlag ? ' — no decision explains this part' : '' }}
              </dd>
            </dl>
            @if (i.decisions?.length) {
              <div
                class="tbl-wrap"
                tabindex="0"
                role="region"
                [attr.aria-label]="'Decisions behind the interaction of ' + i.members.join(' and ')"
              >
                <table class="tbl">
                  <caption class="sr-only">
                    Each decision where the joint and single removals differ
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Decision (UTC)</th>
                      <th scope="col">Joint effect</th>
                      <th scope="col">Σ single effects</th>
                      <th scope="col">Interaction</th>
                      <th scope="col">Why</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of i.decisions; track d.opportunityId) {
                      <tr>
                        <th scope="row">
                          <code>{{ d.opportunityId }}</code> {{ d.memberKey }} · {{ utc(d.atUtc) }}
                        </th>
                        <td>{{ signed(d.jointEffect, currency()) }}</td>
                        <td>{{ signed(d.sumOfSingleEffects, currency()) }}</td>
                        <td>{{ signed(d.interaction, currency()) }}</td>
                        <td class="small">{{ d.explanation }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </article>
        }
      </section>
    }

    @if (sufficiency().length) {
      <section class="panel" aria-labelledby="pi-p2-suff-h" data-testid="pi-p2-sufficiency">
        <h3 id="pi-p2-suff-h">Evidence behind each verdict</h3>
        <ul class="plain">
          @for (e of sufficiency(); track e.ordinal) {
            <li [attr.data-testid]="'pi-p2-suff-' + e.ordinal">
              <strong>{{ e.alternative }}</strong>:
              {{
                e.basis ??
                  e.keepEpisodes + ' episode(s) against Keep (at least ' + e.required + ' needed)'
              }}
              @if (e.next; as n) {
                <div class="small warn">
                  Smallest useful next observation: {{ n.what }} ({{ nextText(n) }})
                </div>
              }
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: [
    `
      tr.flag {
        background: var(--bad-bg, rgba(179, 38, 30, 0.08));
      }
    `,
  ],
})
export class PiP2EvidenceComponent {
  readonly comparison = input.required<PortfolioComparisonDto>();
  readonly currency = input<string | null>(null);

  readonly utc = utc;
  readonly money = money;
  readonly signed = signedMoney;
  readonly check = bridgeCheck;
  readonly icheck = interactionCheck;
  readonly nextText = nextObservationText;
  readonly frozen = computed(() => frozenTermsOf(this.comparison()));
  readonly bridges = computed(() => bridgesOf(this.comparison()));
  readonly interactions = computed(() => interactionsOf(this.comparison()));
  readonly sufficiency = computed(() => sufficiencyOf(this.comparison()));

  short(v: string | null | undefined): string {
    return v ? v.slice(0, 16) : '—';
  }

  priority(v: unknown): string {
    if (v === null || v === undefined) return 'policy default';
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  singles(i: { singleRemovalEffects?: Record<string, number> }): { key: string; value: number }[] {
    return Object.entries(i.singleRemovalEffects ?? {}).map(([key, value]) => ({ key, value }));
  }
}
