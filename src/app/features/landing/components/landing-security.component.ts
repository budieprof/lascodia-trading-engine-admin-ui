import { ChangeDetectionStrategy, Component } from '@angular/core';

import { SECURITY } from '../landing.content';
import { RevealDirective } from '../reveal.directive';
import { SpotlightDirective } from '../spotlight.directive';
import { LandingIconComponent } from './landing-icon.component';

/**
 * Security & governance: an illustrated audit log (a risk-loosening change waiting for its second approval) beside
 * eight compact controls. Roles, not people, in the log — sample entries only.
 */
@Component({
  selector: 'lp-security',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective, SpotlightDirective, LandingIconComponent],
  template: `
    <section class="lp-section lp-section--alt" id="security" aria-labelledby="lp-sec-title">
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>09</b> Security & governance</p>
            <h2 class="lp-h2" id="lp-sec-title">
              Controls your compliance team will <span class="lp-grad-text">actually like</span>.
            </h2>
          </div>
          <p class="lp-lede">
            Access, approvals and evidence are part of the platform, not an afterthought bolted onto
            it.
          </p>
        </header>

        <div class="sec">
          <div class="sec__log" lpReveal aria-hidden="true">
            <div class="sec__loghead">
              <b>Audit log</b>
              <span class="sec__filter">Organisation · today</span>
            </div>
            @for (e of log; track e.time; let i = $index) {
              <div class="sec__row" [style.--i]="i">
                <time>{{ e.time }}</time>
                <span class="sec__who" [class]="'sec__who sec__who--' + e.tone">{{ e.who }}</span>
                <span class="sec__what">
                  {{ e.what }}
                  @if (e.note) {
                    <small [class]="'sec__note sec__note--' + e.tone">{{ e.note }}</small>
                  }
                </span>
              </div>
            }
            <div class="sec__approve">
              <span class="sec__k">1 of 2 approvals</span>
              <span class="sec__progress"><i></i></span>
              <span class="sec__btns"><em>Approve</em><em class="ghost">Reject</em></span>
            </div>
          </div>

          @for (s of items; track s.title; let i = $index) {
            <div class="lp-card sec__item" [lpReveal]="(i % 4) * 70" lpSpot>
              <span class="sec__ic"><lp-icon [name]="s.icon" [size]="18" /></span>
              <h3>{{ s.title }}</h3>
              <p>{{ s.body }}</p>
            </div>
          }
        </div>
      </div>
    </section>
  `,
  styleUrl: './landing-security.component.scss',
})
export class LandingSecurityComponent {
  protected readonly items = SECURITY;
  protected readonly log = [
    {
      time: '09:41',
      who: 'RiskManager',
      tone: 'amber',
      what: 'Raised the daily-loss limit on Account 2',
      note: 'Loosens risk — waiting for a second approval',
    },
    {
      time: '09:40',
      who: 'RiskManager',
      tone: 'blue',
      what: 'Confirmed with a second factor',
      note: 'Step-up',
    },
    {
      time: '09:38',
      who: 'Trader',
      tone: 'green',
      what: 'Placed BUY 0.50 EURUSD on Account 1',
      note: '',
    },
    {
      time: '09:20',
      who: 'Analyst',
      tone: 'violet',
      what: 'Exported a performance statement',
      note: 'Signed download',
    },
    {
      time: '09:02',
      who: 'Directory',
      tone: 'grey',
      what: 'Added a member through SCIM',
      note: '',
    },
    {
      time: '08:55',
      who: 'Owner',
      tone: 'blue',
      what: 'Rotated a terminal credential',
      note: 'Fingerprint only — never shown',
    },
  ];
}
