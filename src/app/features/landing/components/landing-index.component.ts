import { ChangeDetectionStrategy, Component } from '@angular/core';

import { CAPABILITIES } from '../landing.content';
import { RevealDirective } from '../reveal.directive';
import { LandingIconComponent } from './landing-icon.component';

/** "Everything in the box": the whole platform on one sheet, four groups of ten, for the reader who wants a list. */
@Component({
  selector: 'lp-index',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective, LandingIconComponent],
  template: `
    <section class="lp-section" id="everything" aria-labelledby="lp-ix-title">
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>10</b> Everything in the box</p>
            <h2 class="lp-h2" id="lp-ix-title">
              {{ total }} capabilities. <span class="lp-grad-text">One sign-in.</span>
            </h2>
          </div>
          <p class="lp-lede">
            The whole platform on one sheet — every item here ships today, in the same console,
            behind the same permissions.
          </p>
        </header>

        <div class="ix">
          @for (g of groups; track g.group; let i = $index) {
            <section class="ix__col" [lpReveal]="i * 80" [attr.aria-label]="g.group">
              <header class="ix__head">
                <span class="ix__ic"><lp-icon [name]="g.icon" [size]="17" /></span>
                <h3>{{ g.group }}</h3>
                <span class="ix__count">{{ g.items.length }}</span>
              </header>
              <ul>
                @for (it of g.items; track it) {
                  <li>{{ it }}</li>
                }
              </ul>
            </section>
          }
        </div>
      </div>
    </section>
  `,
  styles: [
    `
      .ix {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        border: 1px solid var(--lp-line-strong);
        border-radius: 22px;
        background: var(--lp-card);
        box-shadow: var(--lp-shadow);
        overflow: hidden;
      }
      .ix__col {
        padding: 22px 22px 18px;
      }
      .ix__col + .ix__col {
        border-left: 1px solid var(--lp-line);
      }
      .ix__head {
        display: flex;
        align-items: center;
        gap: 10px;
        padding-bottom: 14px;
        margin-bottom: 8px;
        border-bottom: 1px solid var(--lp-line);
      }
      .ix__ic {
        display: inline-grid;
        place-items: center;
        width: 30px;
        height: 30px;
        border-radius: 9px;
        color: var(--lp-blue);
        background: color-mix(in srgb, var(--lp-blue) 10%, transparent);
      }
      h3 {
        margin: 0;
        font-size: 15px;
        font-weight: 650;
        letter-spacing: -0.01em;
      }
      .ix__count {
        margin-left: auto;
        font-family: var(--lp-mono);
        font-size: 11.5px;
        color: var(--lp-ink-3);
      }
      ul {
        display: grid;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        position: relative;
        padding: 7px 0 7px 18px;
        font-size: 13.5px;
        line-height: 1.4;
        color: var(--lp-ink-2);
        border-bottom: 1px dashed var(--lp-line);
      }
      li:last-child {
        border-bottom: 0;
      }
      li::before {
        content: '';
        position: absolute;
        left: 2px;
        top: 13px;
        width: 6px;
        height: 6px;
        border-radius: 2px;
        background: var(--lp-grad);
      }
      @media (max-width: 1040px) {
        .ix {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .ix__col:nth-child(3) {
          border-left: 0;
        }
        .ix__col:nth-child(n + 3) {
          border-top: 1px solid var(--lp-line);
        }
      }
      @media (max-width: 600px) {
        .ix {
          grid-template-columns: minmax(0, 1fr);
        }
        .ix__col + .ix__col {
          border-left: 0;
          border-top: 1px solid var(--lp-line);
        }
      }
    `,
  ],
})
export class LandingIndexComponent {
  protected readonly groups = CAPABILITIES;
  protected readonly total = CAPABILITIES.reduce((n, g) => n + g.items.length, 0);
}
