import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type Signal,
} from '@angular/core';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

/**
 * Gaps round 2 (engine de9288c8e): every EA instance READ route takes `ea.read` (Operator, RiskManager;
 * `access.operator` implies it), so the EA pages open to a person who may watch the fleet but not steer it.
 * The writes did not move: most need `access.operator`, some a platform key on top (candle source
 * `platform.data.manage`). Every control that calls a write is shown only to a holder of this key — a
 * control with a stricter key of its own checks BOTH.
 */
export const EA_WRITE_KEY = Permission.AccessOperator;

/** Whether the signed-in person may change the EA (call in an injection context). Reactive on the session. */
export function injectEaCanOperate(): Signal<boolean> {
  const auth = inject(AuthService);
  return computed(() => auth.hasPermission(EA_WRITE_KEY));
}

/**
 * The one line a panel shows in place of its controls for a read-only viewer: never a silent disable.
 * `data-testid` = `ea-readonly` (or `ea-readonly-<testId>`).
 */
@Component({
  selector: 'app-ea-read-only-note',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p
    class="ea-ro"
    [attr.data-testid]="testId() ? 'ea-readonly-' + testId() : 'ea-readonly'"
  >
    Read only: changing {{ what() }} needs <code>{{ key }}</code>.
  </p>`,
  styles: [
    `
      :host {
        display: block;
      }
      .ea-ro {
        margin: 0.25rem 0 0;
        font-size: 0.75rem;
        color: var(--text-tertiary);
      }
      .ea-ro code {
        font-size: 0.7rem;
      }
    `,
  ],
})
export class EaReadOnlyNoteComponent {
  /** What the panel would change ("the EA", "the trading window", …). */
  readonly what = input('the EA');
  readonly testId = input<string>('');
  protected readonly key = EA_WRITE_KEY;
}

/** One read-only value a panel shows in place of its control. */
export interface EaReadOnlyFact {
  readonly label: string;
  readonly value: string;
}

/**
 * A form turned into its values for a read-only viewer ("forms become read-only values, not empty").
 * Rows carry `data-testid="ea-ro-fact"`; the list `data-testid="ea-ro-facts[-<testId>]"`.
 */
@Component({
  selector: 'app-ea-read-only-facts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dl
    class="ea-ro-facts"
    [attr.data-testid]="testId() ? 'ea-ro-facts-' + testId() : 'ea-ro-facts'"
  >
    @for (f of facts(); track f.label) {
      <div class="ea-ro-fact" data-testid="ea-ro-fact">
        <dt>{{ f.label }}</dt>
        <dd>{{ f.value }}</dd>
      </div>
    }
  </dl>`,
  styles: [
    `
      :host {
        display: block;
      }
      .ea-ro-facts {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
        gap: 0.35rem 0.9rem;
        margin: 0;
      }
      .ea-ro-fact dt {
        font-size: 0.7rem;
        color: var(--text-tertiary);
      }
      .ea-ro-fact dd {
        margin: 0;
        font-size: 0.8rem;
        color: var(--text-primary);
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class EaReadOnlyFactsComponent {
  readonly facts = input.required<readonly EaReadOnlyFact[]>();
  readonly testId = input<string>('');
}

/** On / Off for a flag, "—" when the engine sent nothing. */
export function onOff(v: boolean | null | undefined): string {
  return v == null ? '—' : v ? 'On' : 'Off';
}

/** A number with its unit, "—" when missing. */
export function withUnit(v: number | string | null | undefined, unit = ''): string {
  if (v == null || v === '' || (typeof v === 'number' && Number.isNaN(v))) return '—';
  return unit ? `${v} ${unit}` : String(v);
}
