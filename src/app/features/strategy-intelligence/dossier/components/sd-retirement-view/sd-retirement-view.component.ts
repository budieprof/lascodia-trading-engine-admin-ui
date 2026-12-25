import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkChipComponent, RkSectionComponent, spaced } from '@shared/components/research-kit';

import {
  EXECUTION_AREA,
  RI_STOP,
  SITUATION_MEANING,
  checkOutcomeState,
  checksOf,
  claimState,
  claimsOf,
  idsOf,
  isAwaiting,
  kvRows,
  machineJson,
  mandatoryState,
  reopenOf,
  responseText,
  situationState,
  stringsOf,
  subjectLink,
} from '../../model/dossier-logic';
import type { StrategyRetirement } from '../../types/dossier.types';

/**
 * The body of one retirement review (FR-X15/X16), in the order the contract acts: the MANDATORY response first (the
 * lifecycle's own protection, with what was done and when — until it is in effect the review is awaiting and nothing
 * is diagnosed), then the diagnosis — one of five situations or insufficient evidence — with the response the existing
 * rules take (SX-4 never takes it), the checks numbered in the contract's order (never re-sorted) with labelled
 * figures, the admission claims and what became of them, the NEGATIVE KNOWLEDGE learned, the reopen triggers (RI-10
 * `ri-reopen/1`, subjects linked, raw trigger behind "Machine-readable") and what it affects / what the data cannot say.
 * The page around it owns the title, state chips, facts and actions.
 */
@Component({
  selector: 'app-sd-retirement-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkSectionComponent],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .lead {
        margin: 0 0 6px;
        font-size: 13px;
        line-height: 1.5;
      }
      .pad {
        padding: 10px 14px;
      }
      .q {
        font-weight: 600;
      }
      .cid {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .src {
        display: block;
        margin-top: 3px;
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .src a,
      .links a {
        color: var(--accent);
        /* Links in text look like links (WCAG 1.4.1): a quiet underline, firmer on hover. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .links {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
      }
    `,
  ],
  template: `
    @let r = review();
    <div class="sd-stack" [attr.data-testid]="'sd-retirement-' + r.id">
      <rk-section
        title="1 · Mandatory response"
        hint="The lifecycle's own protection (a pause / the retirement edge) acts first."
        [tone]="awaiting() ? 'warn' : null"
      >
        <div [attr.data-testid]="'sd-ret-mandatory-' + r.id">
          <p class="lead">
            <rk-chip [state]="mandatory()" />
            The lifecycle's own protection acts first; SX-4 never pauses, resumes or retires.
          </p>
          @if (detail().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="What the lifecycle did table"
            >
              <table class="rk-table">
                <caption>What the lifecycle did, and when</caption>
                <tbody>
                  @for (x of detail(); track x.label) {
                    <tr>
                      <th scope="row">{{ x.label }}</th>
                      <td>{{ x.text }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <details class="sd-machine">
              <summary>Machine-readable</summary>
              <pre>{{ json(r.mandatoryResponseDetail) }}</pre>
            </details>
          } @else {
            <p class="sd-empty">The engine recorded no detail of what the lifecycle did.</p>
          }
        </div>
        @if (awaiting()) {
          <p class="notice notice--warn" role="note">
            Not diagnosed yet: a review is diagnosed only once its protection is in effect (or it
            was not known at the chosen instant).
          </p>
        }
      </rk-section>

      @if (!awaiting()) {
        <rk-section
          title="2 · Diagnosis"
          [hint]="checks().length ? failedText() : 'The situation the checks point to.'"
          [count]="checks().length || null"
          countNoun="checks"
          [flush]="true"
        >
          <div class="pad">
            <p class="lead">
              <rk-chip [state]="situation()" />
              {{ meaning() }}
            </p>
            <p class="lead">
              Response the rules take: <strong>{{ response() }}</strong>
              <span class="muted"> — named, never done here.</span>
            </p>
            @if (r.summary) {
              <p class="lead">{{ r.summary }}</p>
            }
          </div>
          @if (checks().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              [attr.aria-label]="'Checks of review ' + r.id"
            >
              <table class="rk-table" [attr.data-testid]="'sd-ret-checks-' + r.id">
                <caption class="sr-only"
                  >The diagnosis checks, numbered in the order the contract runs them</caption
                >
                <thead>
                  <tr>
                    <th scope="col">Check (contract order)</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Figures</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of checks(); track c.id; let i = $index) {
                    <tr>
                      <th scope="row">
                        <span class="sd-n" aria-hidden="true">{{ i + 1 }}</span>
                        <span class="q">{{ c.question }}</span>
                        <span class="cid">({{ c.id }})</span>
                        @if (c.id === 'regime-detector') {
                          <span class="src">
                            Source: SX-2 market intelligence decline flag —
                            <!-- SX-2: the decline flag this check read (or none for the window). -->
                            @if (declineFlagOf(c); as flag) {
                              <a
                                [routerLink]="[market, 'declines', flag]"
                                [attr.data-testid]="'sd-ret-decline-' + flag"
                                >Decline flag #{{ flag }}</a
                              >
                            } @else if (c.outcome === 'unknown') {
                              <span data-testid="sd-ret-decline-untested"
                                >untested: no SX-2 decline flag for this window ·
                                <a
                                  [routerLink]="[market, 'declines']"
                                  [queryParams]="{ strategyId: r.strategyId }"
                                  >decline flags</a
                                ></span
                              >
                            } @else {
                              <a [routerLink]="market">open market intelligence</a>
                            }
                          </span>
                        }
                        @if (c.id === 'execution' && r.executionDivergenceId) {
                          <span class="src"
                            >Source: SX-5
                            <a [routerLink]="[execution, 'divergences', r.executionDivergenceId]"
                              >divergence #{{ r.executionDivergenceId }}</a
                            ></span
                          >
                        }
                      </th>
                      <td><rk-chip [state]="outcome(c.outcome)" size="sm" /></td>
                      <td>
                        @if (c.figures.length) {
                          <ul class="sd-figs">
                            @for (f of c.figures; track f.label) {
                              <li
                                ><span class="l">{{ f.label }}</span>
                                <span class="v">{{ f.value }}</span></li
                              >
                            }
                          </ul>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>{{ c.detail || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sd-empty pad"
              >The checks are recorded with the full review; none were sent here.</p
            >
          }
        </rk-section>
      }

      @if (claims().length) {
        <rk-section
          title="3 · Admission claims"
          [count]="claims().length"
          countNoun="claims"
          [flush]="true"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Admission claims table">
            <table class="rk-table" [attr.data-testid]="'sd-ret-claims-' + r.id">
              <caption class="sr-only">Each admission claim and what the review found</caption>
              <thead>
                <tr>
                  <th scope="col">Claim</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Evidence</th>
                </tr>
              </thead>
              <tbody>
                @for (c of claims(); track $index) {
                  <tr>
                    <th scope="row">{{ c.claim }}</th>
                    <td><rk-chip [state]="claim(c.status)" size="sm" /></td>
                    <td>{{ c.evidence || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </rk-section>
      }

      @if (r.negativeKnowledge) {
        <rk-section
          title="4 · Negative knowledge"
          tone="info"
          hint="What this review learned does not hold."
        >
          <p class="notice notice--info" role="note" [attr.data-testid]="'sd-ret-negative-' + r.id">
            <span>{{ r.negativeKnowledge }}</span>
          </p>
        </rk-section>
      }

      @if (reopen().length || stops().length) {
        <rk-section
          title="5 · Reopen triggers"
          [count]="reopen().length"
          countNoun="triggers"
          hint="What would reopen the question (RI-10 ri-reopen/1)."
          [flush]="true"
        >
          @if (reopen().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Reopen triggers table"
            >
              <table class="rk-table" [attr.data-testid]="'sd-ret-reopen-' + r.id">
                <caption class="sr-only">Reopen triggers of this review</caption>
                <thead>
                  <tr>
                    <th scope="col">Reopens when</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Subjects</th>
                    <th scope="col">RI-10 stop</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of reopen(); track $index) {
                    <tr>
                      <th scope="row">
                        {{ t.text }}
                        <details class="sd-machine">
                          <summary>Machine-readable</summary>
                          <pre>{{ json(t.raw) }}</pre>
                        </details>
                      </th>
                      <td>
                        @if (t.kind) {
                          <rk-chip kind="fact" [label]="kindText(t.kind)" size="sm" />
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>
                        <span class="links">
                          @for (s of t.subjects; track s) {
                            @if (subject(s).route; as route) {
                              <a [routerLink]="route">{{ subject(s).label }}</a>
                            } @else {
                              <span class="cid">{{ s }}</span>
                            }
                          } @empty {
                            <span class="muted">—</span>
                          }
                        </span>
                      </td>
                      <td>
                        @if (t.stopRecordId) {
                          <a
                            [routerLink]="[stop, t.stopRecordId]"
                            [attr.data-testid]="'sd-ret-stop-' + t.stopRecordId"
                            >Stop #{{ t.stopRecordId }}</a
                          >
                        } @else {
                          <span class="muted">none</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (stops().length) {
            <p class="sd-note pad" [attr.data-testid]="'sd-ret-stops-' + r.id">
              Research stops behind this strategy:
              @for (s of stops(); track s) {
                <a [routerLink]="[stop, s]">#{{ s }}</a
                >{{ $last ? '' : ', ' }}
              }
            </p>
          }
        </rk-section>
      }

      @if (limits().length || affected().length) {
        <rk-section title="6 · What it affects and what the data cannot say">
          <details [open]="limits().length > 0">
            <summary
              >{{ affected().length }} affected · {{ limits().length }} data limit(s)</summary
            >
            @if (affected().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="What it affects table"
              >
                <table class="rk-table">
                  <caption class="sr-only">What the review affects</caption>
                  <tbody>
                    @for (a of affected(); track a.label) {
                      <tr>
                        <th scope="row">{{ a.label }}</th>
                        <td>
                          {{ a.text }}
                          @for (l of a.links; track l.label) {
                            <a class="sd-sub" [routerLink]="l.route">{{ l.label }}</a>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (limits().length) {
              <ul class="sd-checklist">
                @for (l of limits(); track $index) {
                  <li
                    ><span class="g" aria-hidden="true">▲</span><span>{{ l }}</span></li
                  >
                }
              </ul>
            }
          </details>
        </rk-section>
      }
    </div>
  `,
})
export class SdRetirementViewComponent {
  readonly review = input.required<StrategyRetirement>();
  readonly execution = EXECUTION_AREA;
  /** SX-2 market intelligence (the regime-detector check links its decline flag). */
  readonly market = '/strategy-intelligence/market';
  readonly stop = RI_STOP;
  readonly json = machineJson;
  readonly outcome = checkOutcomeState;
  readonly claim = claimState;
  readonly subject = subjectLink;
  readonly awaiting = computed(() => isAwaiting(this.review()));
  readonly mandatory = computed(() => mandatoryState(this.review().mandatoryResponse));
  readonly situation = computed(() => situationState(this.review().situation));
  readonly meaning = computed(() => SITUATION_MEANING[this.review().situation ?? ''] ?? '');
  readonly response = computed(() => responseText(this.review().response));
  readonly detail = computed(() => kvRows(this.review().mandatoryResponseDetail));
  readonly checks = computed(() => checksOf(this.review().checks));
  readonly failedText = computed(() => {
    const c = this.checks();
    const failed = c.filter((x) => checkOutcomeState(x.outcome).tone === 'bad').length;
    return `${failed} of ${c.length} checks failed (counted from the checks shown), in the contract's order.`;
  });
  readonly claims = computed(() => claimsOf(this.review().claims));
  readonly reopen = computed(() => {
    // The same rows `reopenOf` reads (objects only), so the raw trigger lines up with its row.
    const raw = (
      Array.isArray(this.review().reopenConditions)
        ? (this.review().reopenConditions as unknown[])
        : []
    ).filter((x) => !!x && typeof x === 'object' && !Array.isArray(x));
    return reopenOf(this.review().reopenConditions).map((t, i) => ({
      ...t,
      raw: (raw[i] as Record<string, unknown> | undefined)?.['trigger'] ?? null,
    }));
  });
  readonly stops = computed(() => idsOf(this.review().researchStopIds));
  readonly limits = computed(() => stringsOf(this.review().dataLimits));
  readonly affected = computed(() => kvRows(this.review().affected));
  /** `numbers.declineFlagId` of the regime-detector check, when it is a positive whole number. */
  declineFlagOf(c: { numbers: { key: string; value: string }[] }): number | null {
    const v = Number(c.numbers.find((n) => n.key === 'declineFlagId')?.value);
    return Number.isInteger(v) && v > 0 ? v : null;
  }

  kindText(k: string): string {
    return spaced(k);
  }
}
