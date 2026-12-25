import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RkChipComponent, RkNoticeComponent, asOfText } from '@shared/components/research-kit';

import { routeNotServed } from '../../model/pi-availability';
import { pauseBanner } from '../../model/pi-logic';
import { PiActivityService, type PiTickle } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { PortfolioIntelligencePauseStatusDto } from '../../types/pi.types';

/**
 * The PI shell's run-state row (kit v3 §14 "Not in the kit": composed from `rk-notice` + `rk-chip`). Reads
 * `GET pause-status` (portfolio.read) and shows itself ONLY while work is paused — for this organisation or
 * platform-wide — with the engine's time (UTC), its note (capture keeps running, queued work waits) and its read time.
 * Re-read on `admin.paused` / `admin.resumed` (and on reconnect / tab return / the safety poll). A banner, not a page
 * state: an engine without the route (plain 404), a refusal or a failed first read shows nothing; a failed re-read keeps
 * what was shown. portfolio.admin holders get a link to Admin — the switch itself lives there, never here.
 */
@Component({
  selector: 'app-pi-pause-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkNoticeComponent, RkChipComponent],
  styles: [
    `
      :host {
        display: block;
      }
      :host:empty {
        display: none;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .asof {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .note {
        display: block;
        margin-top: 2px;
      }
      a {
        color: var(--accent);
        text-decoration: underline;
        white-space: nowrap;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
    `,
  ],
  template: `
    @if (view(); as v) {
      <rk-notice tone="warn" testId="pi-pause-banner">
        <span class="row">
          <rk-chip
            tone="off"
            [label]="v.scope === 'global' ? 'Paused platform-wide' : 'Paused'"
            testId="pi-pause-chip"
          />
          <strong data-testid="pi-pause-since">{{ v.headline }}</strong>
          <span class="asof" data-testid="pi-pause-asof">{{ asOf(v.readAtUtc) }}</span>
        </span>
        @if (v.alsoTenant) {
          <span class="note" data-testid="pi-pause-also-tenant">{{ v.alsoTenant }}</span>
        }
        <span class="note" data-testid="pi-pause-note">{{ v.note }}</span>
        @if (isAdmin()) {
          <span rkNoticeActions>
            <a routerLink="/portfolio-intelligence/admin" data-testid="pi-pause-admin-link"
              >Open Admin</a
            >
          </span>
        }
      </rk-notice>
    }
  `,
})
export class PiPauseBannerComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly status = signal<PortfolioIntelligencePauseStatusDto | null>(null);
  readonly view = computed(() => pauseBanner(this.status()));
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.PortfolioAdmin));

  asOf(iso: string | null): string {
    return asOfText(iso);
  }

  ngOnInit(): void {
    this.read();
    const sub = this.activity?.changes('admin').subscribe((t: PiTickle) => {
      // A push concerns the banner only when it is the switch itself; reconnect / visible / poll catch it up.
      if (t.cause === 'push' && !(t.event?.kind ?? '').startsWith('admin.')) return;
      this.read();
    });
    this.destroyRef.onDestroy(() => sub?.unsubscribe());
  }

  private read(): void {
    this.api.pauseStatus().subscribe({
      next: (r) => {
        if (r?.status && r.data) this.status.set(r.data);
        else if (r && r.status === false) this.status.set(null);
      },
      error: (err: unknown) => {
        // An engine without the route: no banner. Any other failure keeps what was shown (stale beats a guess).
        if (routeNotServed(err)) this.status.set(null);
      },
    });
  }
}
