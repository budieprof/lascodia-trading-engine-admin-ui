import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The ONE way a PI view says that something touches (or may touch) a live trading account: a full-width banner whose
 * first words NAME the state ("Live account: change in effect"), then what it is and since when, with room for the
 * action that undoes it (projected content). Never a small pill in a heading. `tone`: `live` = a change is in effect
 * now (bad tone), `may` = changes may be applied (warn tone). Inline styles: used by account and org pages alike and
 * read in specs that do not resolve `styleUrls`.
 */
@Component({
  selector: 'app-pi-live-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      margin: 0 0 12px;
    }
    .live {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      padding: 12px 16px;
      border-radius: 6px;
      border: 1px solid var(--loss, #c62828);
      border-left-width: 6px;
      background: color-mix(in srgb, var(--loss, #c62828) 10%, transparent);
    }
    .live--may {
      border-color: var(--warning, #9a5b00);
      background: color-mix(in srgb, var(--warning, #9a5b00) 10%, transparent);
    }
    .live__state {
      font-weight: 700;
      font-size: 1rem;
      letter-spacing: 0.01em;
    }
    .live__detail {
      flex: 1 1 280px;
      min-width: 0;
    }
    .live__actions {
      display: flex;
      gap: 8px;
    }
  `,
  template: `
    <div class="live" [class.live--may]="tone() === 'may'" role="status">
      <span class="live__state" data-testid="pi-live-state">{{ label() }}</span>
      <span class="live__detail"><ng-content /></span>
      <span class="live__actions"><ng-content select="[liveAction]" /></span>
    </div>
  `,
})
export class PiLiveBannerComponent {
  /** The state in words, e.g. "Live account: change in effect". */
  readonly label = input.required<string>();
  readonly tone = input<'live' | 'may'>('live');
}
