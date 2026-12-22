import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  DOSSIER_AREA,
  countText,
  entriesOf,
  envelopeOf,
  stringsOf,
  words,
} from '../../model/dossier-logic';
import type { StrategyAdmission } from '../../types/dossier.types';

/**
 * One admission record version (FR-X14): where the strategy came from, the hypothesis AS STATED (never invented), the
 * behaviour envelope it is judged against, the gates and funding at admission, what would reopen it, and every evidence gap
 * named. A backfilled record was reconstructed after the fact from what was recorded then.
 */
@Component({
  selector: 'app-sd-admission-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let a = admission();
    <article
      class="panel"
      [attr.aria-labelledby]="'sd-adm-h-' + a.id"
      [attr.data-testid]="'sd-admission-' + a.id"
    >
      <h4 [id]="'sd-adm-h-' + a.id">
        @if (link()) {
          <a [routerLink]="[area, 'admissions', a.id]">Version {{ a.version }}</a>
        } @else {
          Version {{ a.version }}
        }
        <span class="pill">{{ a.source }}</span>
        <span class="pill">{{ a.stage }}</span>
        @if (a.backfilled) {
          <span class="pill tone-warn" data-testid="sd-adm-backfilled">backfilled</span>
        }
      </h4>
      <dl class="kv">
        <dt>Source</dt>
        <dd>{{ a.sourceDetail || words(a.source) }}</dd>
        <dt>Admitted</dt>
        <dd>{{ a.admittedAtUtc ? utc(a.admittedAtUtc) : 'not admitted (candidate)' }}</dd>
        <dt>Hypothesis</dt>
        <dd [attr.data-testid]="'sd-adm-hypothesis-' + a.id">
          @if (a.hypothesis) {
            “{{ a.hypothesis }}” <span class="small muted">— {{ a.hypothesisSource }}</span>
          } @else {
            Not stated by an author (none is invented).
          }
        </dd>
        <dt>Behaviour envelope</dt>
        <dd [attr.data-testid]="'sd-adm-envelope-' + a.id">
          @if (env(); as e) {
            {{ words(e.basis) }}
            @if (e.registeredLow !== null && e.registeredHigh !== null) {
              · registered {{ e.registeredLow }}R … {{ e.registeredHigh }}R per trade
            } @else if (e.expectedNetRPerTrade !== null) {
              · {{ e.expectedNetRPerTrade }}R ± {{ e.perTradeSdR ?? '?' }}R per trade
            }
            @if (e.maxDrawdownR !== null) {
              · drawdown bound {{ e.maxDrawdownR }}R
            }
            ·
            <span [attr.data-testid]="'sd-adm-evidence-' + a.id">{{
              count(
                e.evidenceTrades,
                'evidence trades',
                'the envelope does not record how many trades it rests on'
              )
            }}</span>
            @if (!e.usable) {
              <span class="pill tone-warn"
                >not usable — a review can only say insufficient evidence</span
              >
            }
            <div class="small muted">{{ e.source }}</div>
          } @else {
            none recorded
          }
        </dd>
        @if (a.lineageRootStrategyId && a.lineageRootStrategyId !== a.strategyId) {
          <dt>Lineage</dt>
          <dd>
            root
            <a [routerLink]="['/strategies', a.lineageRootStrategyId]"
              >strategy #{{ a.lineageRootStrategyId }}</a
            >
            ·
            <span [attr.data-testid]="'sd-adm-lineage-trials-' + a.id">{{
              count(a.lineageTrialCount, 'inherited trials', 'the lineage's trial count is not recorded')
            }}</span>
          </dd>
        }
        @if (a.rehabilitationId) {
          <dt>Rehabilitation</dt>
          <dd>
            <a [routerLink]="[area, 'rehabilitations', a.rehabilitationId]"
              >rehabilitation #{{ a.rehabilitationId }}</a
            >
          </dd>
        }
        <dt>Known</dt>
        <dd>
          {{ utc(a.knownAtUtc) }} · {{ a.builderVersion
          }}{{ a.strategyConfigHash ? ' · config ' + a.strategyConfigHash : '' }}
        </dd>
      </dl>
      @if (gaps().length) {
        <div class="notice notice--warn" role="note" [attr.data-testid]="'sd-adm-gaps-' + a.id">
          <span>Evidence gaps:</span>
          <ul class="plain">
            @for (g of gaps(); track $index) {
              <li class="small">{{ g }}</li>
            }
          </ul>
        </div>
      }
      @if (reopen().length) {
        <p class="small"><strong>Reopen when:</strong></p>
        <ul class="plain">
          @for (r of reopen(); track $index) {
            <li class="small">{{ r }}</li>
          }
        </ul>
      }
      @if (gates().length || funding().length) {
        <details>
          <summary>Gates and funding at admission</summary>
          <dl class="kv">
            @for (g of gates(); track g.key) {
              <dt>gate · {{ g.key }}</dt>
              <dd>
                <code class="clip">{{ g.value }}</code>
              </dd>
            }
            @for (f of funding(); track f.key) {
              <dt>funding · {{ f.key }}</dt>
              <dd>
                <code class="clip">{{ f.value }}</code>
              </dd>
            }
          </dl>
        </details>
      }
    </article>
  `,
})
export class SdAdmissionViewComponent {
  readonly admission = input.required<StrategyAdmission>();
  readonly link = input(true);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly count = countText;
  readonly env = computed(() => envelopeOf(this.admission()));
  readonly gaps = computed(() => stringsOf(this.admission().evidenceGaps));
  readonly reopen = computed(() => stringsOf(this.admission().reopenConditions));
  readonly gates = computed(() => entriesOf(this.admission().gates));
  readonly funding = computed(() => entriesOf(this.admission().funding));
}
