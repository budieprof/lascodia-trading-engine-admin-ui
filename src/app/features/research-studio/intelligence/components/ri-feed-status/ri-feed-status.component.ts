import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { FeedMode } from '../../../model/activity';

/** How the area keeps up: live (SignalR + a slow safety poll), polling (hub down) or offline. */
@Component({
  selector: 'app-ri-feed-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <span class="pill" [class]="'pill tone-' + tone()" role="status" data-testid="ri-feed-status">
      {{ text() }}
    </span>
  `,
})
export class RiFeedStatusComponent {
  readonly mode = input.required<FeedMode>();
  readonly tone = computed(() =>
    this.mode() === 'live' ? 'ok' : this.mode() === 'polling' ? 'warn' : 'bad',
  );
  readonly text = computed(() =>
    this.mode() === 'live'
      ? 'Live updates'
      : this.mode() === 'polling'
        ? 'Live updates unavailable — refreshing every 10 s'
        : 'Offline — retrying every 30 s',
  );
}
