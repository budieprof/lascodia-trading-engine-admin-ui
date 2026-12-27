import { entitlementRefusalMessage } from '@core/market-data/entitlement-refusal';
import { ScriptingApiError } from '@core/services/scripting.service';
import { deniedReadCode, deniedReadError } from '../display/exposure/read-access';

/** Stored candles return an envelope or HTTP error, session bars a scripting error.
 * Only a confirmed refusal invalidates the reader. A failed poll is retryable. */
export function candleDenial(error: unknown): { entitlement: string | null } | null {
  const scripting = error instanceof ScriptingApiError;
  const entitlement = entitlementRefusalMessage(
    scripting ? { responseCode: error.code, message: error.message } : error,
  );
  const denied = scripting
    ? deniedReadCode(error.code) || error.httpStatus === 401 || error.httpStatus === 403
    : deniedReadError(error) ||
      (!!error &&
        typeof error === 'object' &&
        'responseCode' in error &&
        deniedReadCode(error.responseCode));
  return entitlement || denied ? { entitlement } : null;
}
