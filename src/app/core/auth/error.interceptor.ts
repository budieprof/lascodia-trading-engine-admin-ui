import { inject } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService, isStepUpError } from './auth.service';
import { NotificationService } from '../notifications/notification.service';
import { ResponseData } from '../api/api.types';
import { SUPPRESS_ERROR_TOAST } from '../api/api.service';
import { AuthResponseCode, type BffSession, CSRF_HEADER } from './bff.types';
import { CSRF_RETRIED, SKIP_SESSION_HANDLING } from './http-context';
import { StepUpService } from './step-up.service';
import { SessionSyncService } from './session-sync.service';
import { isTenantChangedError } from './expected-tenant.interceptor';
import { quotaRefusalLink, quotaRefusalMessage } from '../plans/quota-refusal';
import { entitlementRefusalMessage } from '../market-data/entitlement-refusal';

function responseCodeOf(error: HttpErrorResponse): string | null {
  const body = error.error as { responseCode?: unknown } | null;
  return body && typeof body === 'object' && typeof body.responseCode === 'string'
    ? body.responseCode
    : null;
}

/**
 * `bffAuth` on (contract C3.1/C3.2): the browser holds no token, so there is nothing to refresh —
 * the engine refreshes the session's tokens itself. A 401 is therefore one of two things:
 *  - a step-up challenge (`-401-stepup`): go and sign in again with a second factor, then offer to
 *    finish the refused action ({@link StepUpService});
 *  - the session is gone (revoked, expired, idle): send the person to sign in again.
 * A 403 `-403-csrf` means our CSRF token is stale (the session rotated it): re-read the session
 * and retry the request ONCE with the new token.
 * Returns null when the error is not one of these, so the common handling applies.
 */
function handleBffAuthError(
  req: HttpRequest<unknown>,
  retry: (r: HttpRequest<unknown>) => Observable<HttpEvent<unknown>>,
  error: HttpErrorResponse,
  auth: AuthService,
  before: BffSession | null,
  notify: NotificationService,
  stepUp: StepUpService,
  onTenantChanged: () => void,
): Observable<HttpEvent<unknown>> | null {
  if (req.context.get(SKIP_SESSION_HANDLING)) return null;

  if (error.status === 401) {
    if (isStepUpError(error)) {
      stepUp.challenge(req);
      return throwError(() => error);
    }
    if (auth.isAuthenticated()) {
      notify.error('Your session has ended. Sign in again to continue.');
      auth.sessionEnded();
    }
    return throwError(() => error);
  }

  if (
    error.status === 403 &&
    responseCodeOf(error) === AuthResponseCode.Csrf &&
    !req.context.get(CSRF_RETRIED)
  ) {
    // The organisation this request was made for. Another tab may switch it between the refusal
    // and the refresh; the replay would then be stamped with — and land in — the new one while
    // this tab still shows the old one (review 2026-11-17). Never replay across that change.
    const tenantBefore = before?.activeTenant?.id ?? null;
    return from(auth.refreshSession()).pipe(
      switchMap((session) => {
        if (!session?.csrfToken) return throwError(() => error);
        const tenantAfter = session.activeTenant?.id ?? null;
        if (tenantAfter !== tenantBefore) {
          onTenantChanged();
          return throwError(() => error);
        }
        // A refreshed CSRF token only authorizes a retry in the original security
        // context. The server still authorizes the request and its resource scope.
        if (
          !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
          (!before ||
            before.user.id !== session.user.id ||
            before.sessionId !== session.sessionId ||
            before.impersonation?.actorUserId !== session.impersonation?.actorUserId ||
            before.impersonation?.readOnly !== session.impersonation?.readOnly ||
            before.isPlatformStaff !== session.isPlatformStaff ||
            before.permissions.some((key) => !session.permissions.includes(key)))
        ) {
          notify.error(
            'Your session or permissions changed. Review the action before trying again.',
          );
          return throwError(() => error);
        }
        // Through the whole error handling again (a second refusal is explained, not retried).
        return retry(
          req.clone({
            setHeaders: { [CSRF_HEADER]: session.csrfToken },
            context: req.context.set(CSRF_RETRIED, true),
          }),
        );
      }),
    );
  }
  return null;
}

/**
 * Paths we never try to silently refresh on a 401 — refreshing during login
 * or refresh itself would loop forever, and the logout endpoint failing with
 * 401 just means the server has already moved on (no need to fight it).
 */
const REFRESH_EXEMPT = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/token'];

/**
 * Of the refresh-exempt paths, only a failed *refresh* means the session is
 * genuinely beyond saving. A 401 from a login endpoint means the credentials
 * were wrong — the login form reports that itself — and from logout it means
 * the server has already dropped the session. Tearing down on those was
 * actively harmful: it re-navigated to /login, which discarded the returnUrl
 * the user was carrying, and toasted "Session expired" over a plain typo.
 *
 * Substring-matched, so `/admin/auth/refresh` is covered by the same entry.
 */
const SESSION_ENDING_PATHS = ['/auth/refresh'];

function shouldAttemptRefresh(req: HttpRequest<unknown>): boolean {
  // Marker header set by the retried request — never refresh more than once
  // per original call to avoid recursive loops on a genuinely-bad token.
  if (req.headers.has('X-Skip-Auth-Retry')) return false;
  return !REFRESH_EXEMPT.some((p) => req.url.includes(p));
}

export const errorInterceptor: HttpInterceptorFn = (original, next) => {
  const authService = inject(AuthService);
  const notificationService = inject(NotificationService);
  const stepUp = authService.mode === 'bff' ? inject(StepUpService) : null;
  const sessionSync = authService.mode === 'bff' ? inject(SessionSyncService) : null;

  // A parallel refresh can finish while the original write is still in flight.
  // Compare retries with the identity and grants at dispatch, before any refusal.
  const originalSession = stepUp ? authService.session() : null;
  const run = (req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> =>
    next(req).pipe(
      catchError((error: HttpErrorResponse) => {
        // Another tab moved the shared session to a different organisation: the expected-tenant
        // interceptor already said so and is reloading the console — no second toast.
        if (isTenantChangedError(error)) return throwError(() => error);
        if (stepUp) {
          const handled = handleBffAuthError(
            req,
            run,
            error,
            authService,
            originalSession,
            notificationService,
            stepUp,
            () => sessionSync?.tenantChangedElsewhere(),
          );
          if (handled) return handled;
          // A 401 the BFF branch passed over (a session probe) is the caller's to explain.
          if (error.status === 401) return throwError(() => error);
          // Refusals carry a specific reason in BFF mode (read-only impersonation, wrong
          // organisation, policy) — show it rather than the generic line.
          if (error.status === 403 && !req.context.get(SUPPRESS_ERROR_TOAST)) {
            const body = error.error as ResponseData<unknown> | null;
            showRefusal(
              notificationService,
              quotaRefusalMessage(error) ??
                entitlementRefusalMessage(error) ??
                (body?.message || 'You do not have permission to perform this action.'),
              error,
            );
            return throwError(() => error);
          }
        }

        if (error.status === 401) {
          // Try to silently renew the session before giving up. The product
          // requirement is "never log me out automatically" — every 401 first
          // gets one refresh attempt; only if refresh ITSELF fails do we tear
          // the session down and route to /login.
          if (shouldAttemptRefresh(req)) {
            return authService.refreshToken().pipe(
              switchMap((newToken) => {
                if (!newToken) {
                  // Refresh failed too — the token is genuinely beyond saving
                  // (jti revoked, past grace window, account deactivated).
                  // This is the only path that drops the session.
                  //
                  // expired:true so the route the user was on is captured as a
                  // returnUrl and login puts them back there rather than on the
                  // dashboard.
                  //
                  // Guarded on actually HAVING a session: on a cold boot the
                  // first probe 401s, the refresh has nothing to renew, and a
                  // visitor who never logged in would be told their session
                  // expired over an empty state.
                  if (authService.isAuthenticated()) {
                    authService.logout({ expired: true });
                    notificationService.error('Session expired. Please log in again.');
                  }
                  return throwError(() => error);
                }
                // Re-issue the original request with the fresh bearer attached
                // and an X-Skip-Auth-Retry marker so a *second* 401 from the
                // retry doesn't kick off another refresh cycle.
                const retried = req.clone({
                  setHeaders: {
                    Authorization: `Bearer ${newToken}`,
                    'X-Skip-Auth-Retry': '1',
                  },
                });
                return next(retried);
              }),
            );
          }

          // Refresh-exempt path hit a 401. Only refresh failing here is a dead
          // session; login/logout 401s are handled by their own callers.
          if (
            SESSION_ENDING_PATHS.some((p) => req.url.includes(p)) &&
            authService.isAuthenticated()
          ) {
            authService.logout({ expired: true });
            notificationService.error('Session expired. Please log in again.');
          }
          return throwError(() => error);
        }

        // The caller owns the error presentation (inline error state + retry).
        // Session handling above still applies; only the toast is withheld.
        if (req.context.get(SUPPRESS_ERROR_TOAST)) {
          return throwError(() => error);
        }

        if (error.status === 403) {
          // A plan quota refusal says what the plan allows, a market-data entitlement refusal which feed the
          // organisation lacks; anything else is a permission refusal.
          showRefusal(
            notificationService,
            quotaRefusalMessage(error) ??
              entitlementRefusalMessage(error) ??
              'You do not have permission to perform this action.',
            error,
          );
          return throwError(() => error);
        }

        // Check for business error in response body
        const body = error.error as ResponseData<unknown> | null;
        if (body && body.responseCode && !body.status) {
          const message = body.message ?? `Request failed [${body.responseCode}]`;
          notificationService.error(message);
          return throwError(() => error);
        }

        if (error.status === 0) {
          notificationService.error('Unable to connect to the server. Please check your network.');
        } else if (error.status >= 500) {
          notificationService.error('A server error occurred. Please try again later.');
        } else if (error.status !== 404) {
          const fallbackMessage =
            error.error?.message ?? error.message ?? 'An unexpected error occurred.';
          notificationService.error(fallbackMessage);
        }

        return throwError(() => error);
      }),
    );

  return run(original);
};

/** A refusal toast; a plan-limit refusal carries a link to Usage & billing (freemium program). */
function showRefusal(notify: NotificationService, message: string, error: unknown): void {
  const link = quotaRefusalLink(error);
  if (link) notify.error(message, link);
  else notify.error(message);
}
