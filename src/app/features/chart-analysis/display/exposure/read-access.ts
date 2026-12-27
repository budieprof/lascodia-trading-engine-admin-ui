import { ApiError } from '@core/api/api.types';

/** A hidden resource (-14) and an access refusal both invalidate cached
 * private rows. Ordinary read failures can retain the last known exposure. */
export function deniedReadCode(code: unknown): code is string {
  return typeof code === 'string' && ['-14', '-401', '401', '-403', '403'].includes(code);
}

export function deniedReadError(error: unknown): boolean {
  if (error instanceof ApiError) return deniedReadCode(error.code);
  return (
    !!error &&
    typeof error === 'object' &&
    'status' in error &&
    (error.status === 401 || error.status === 403)
  );
}
