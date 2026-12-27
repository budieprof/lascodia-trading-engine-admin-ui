import { Injectable, signal } from '@angular/core';

/** Owned by one console shell. A child workspace may temporarily fold navigation into its own drawer. */
@Injectable()
export class LayoutNavigation {
  readonly collapsed = signal(false);
  readonly folded = signal(false);
  /** The page wants the shell's notices beside the breadcrumbs: one that comes or goes must not move the page. */
  readonly noticesBeside = signal(false);
}
