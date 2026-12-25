import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { RkSectionComponent, RkStateComponent } from '@shared/components/research-kit';

/**
 * `/research-studio/lab/<anything that is not a lab page or a record id>`, inside the lab shell (its h1 is the area's, so
 * this is level 2). Says what was asked for and where the laboratory's pages are. Reads nothing from the engine.
 */
@Component({
  selector: 'app-lab-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkSectionComponent, RkStateComponent],
  template: `
    <rk-section title="No such laboratory page" testId="lab-not-found">
      <div style="padding: 10px 14px">
        <rk-state
          status="notFound"
          [message]="'Nothing in the laboratory is at ' + path() + '.'"
          [compact]="true"
        />
        <p style="margin: 8px 0 4px">
          An investigation's address is <code>/research-studio/lab/investigations/</code> followed
          by its number; a calibration's is <code>/research-studio/lab/calibrations/</code> and its
          number.
        </p>
        <ul style="margin: 0; padding-left: 18px">
          <li>
            <a routerLink="/research-studio/lab" data-testid="lab-not-found-investigations"
              >Investigations</a
            >
            — every investigation and the switches
          </li>
          <li>
            <a routerLink="/research-studio/lab/synthetic-sets" data-testid="lab-not-found-sets"
              >Synthetic sets</a
            >
            — the planted-effect markets calibrations run on
          </li>
        </ul>
      </div>
    </rk-section>
  `,
})
export class LabNotFoundComponent {
  private readonly router = inject(Router);
  readonly path = computed(() => this.router.url.split('?')[0]);
}
