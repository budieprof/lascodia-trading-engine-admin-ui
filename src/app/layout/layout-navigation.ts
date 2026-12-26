import { Injectable, signal } from '@angular/core';

/** Owned by one console shell. A child workspace may temporarily fold navigation into its own drawer. */
@Injectable()
export class LayoutNavigation {
  readonly collapsed = signal(false);
  readonly folded = signal(false);
}
