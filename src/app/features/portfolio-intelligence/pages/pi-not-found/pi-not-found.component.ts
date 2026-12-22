import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Anything else under `/portfolio-intelligence` (a mistyped page): no engine call. */
@Component({
  selector: 'app-pi-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div role="alert" data-testid="pi-not-found">
      <h2>Not found</h2>
      <p>There is no Portfolio Intelligence page at this address.</p>
      <a routerLink="/portfolio-intelligence">Back to Portfolio Intelligence</a>
    </div>
  `,
})
export class PiNotFoundComponent {}
