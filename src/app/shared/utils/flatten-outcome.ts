/**
 * What the console may say after a flatten. ONE place, used by every caller (organisation risk page,
 * EA control panel, fleet bar, assistant cards).
 *
 * The rule: a flatten QUEUES close requests for the EAs. Nothing the engine answers here proves that a
 * position is closed, so no text below says so; every one sends the person to MT5 to look.
 *
 * Emergency flatten (`POST admin/emergency-flatten/{account/{id}|tenant|platform}`), both HTTP 200:
 * `status: true` = every close was queued; `status: false`, `-206` = it RAN (kill switch, cancels, the
 * closes it could queue) but something was not queued, and `message` names each account, symbol and
 * ticket. The message is shown as sent. An engine without `-206` answers `status: true` with its own
 * wording, which may claim more than it knows, so a success shows the engine's text only when that text
 * itself says the closes are queued. One success is no success: "its kill switch could not be engaged".
 */

/** The flatten ran, but at least one close or cancel could not be queued. */
export const FLATTEN_INCOMPLETE_CODE = '-206';

export const FLATTEN_CHECK =
  'Queued is not closed: check in MT5 that the account is flat and no order is left.';

/** The engine queued the closes but could not halt new orders (it once answered this as a success). */
const KILL_SWITCH_FAILED = /kill switch[^.]{0,40}\b(?:could not|not (?:be )?engaged|failed)/i;

/**
 * How each outcome is shown; all of them stay until dismissed. Never green: the engine may answer success while an
 * account still holds positions (hedging accounts).
 */
export function flattenTone(o: FlattenOutcome): 'warning' | 'error' {
  return o.kind === 'queued' ? 'warning' : 'error';
}

export interface FlattenOutcome {
  kind: 'queued' | 'notHalted' | 'incomplete' | 'unknown' | 'refused';
  message: string;
}

/** Every close was queued. `target` reads inside a sentence ("the organisation", "account 7 (1007)"). */
export function flattenQueued(target: string, engineMessage?: string | null): FlattenOutcome {
  const said = engineMessage?.trim() ?? '';
  if (KILL_SWITCH_FAILED.test(said))
    return {
      kind: 'notHalted',
      message:
        `Flatten of ${target}: close requests sent, but the KILL SWITCH IS NOT ENGAGED, so new orders can still open. ` +
        `Engage it by hand now. ${FLATTEN_CHECK} Engine: ${said}`,
    };
  if (/queued, not confirmed closed/i.test(said))
    return { kind: 'queued', message: `${said} ${FLATTEN_CHECK}` };
  return {
    kind: 'queued',
    message: `Flatten of ${target}: close requests sent. ${FLATTEN_CHECK}`,
  };
}

/** A flatten that did not answer "all queued". `err` is an `ApiError`, an `HttpErrorResponse` or an envelope. */
export function flattenFailure(target: string, err: unknown): FlattenOutcome {
  const { code, http, message } = read(err);
  if (code === FLATTEN_INCOMPLETE_CODE) {
    return {
      kind: 'incomplete',
      message:
        `Flatten of ${target} is INCOMPLETE. Close by hand in MT5 whatever is listed as not queued, ` +
        `then check that the account is flat. ${message ?? 'The engine sent no list: check every position.'}`,
    };
  }
  // No answer, a server error or an unreadable one: it may have run in part, so never "not started".
  if (!code || code === 'UNKNOWN' || http === 0 || (http !== null && http >= 500)) {
    return {
      kind: 'unknown',
      message:
        `The engine did not confirm the flatten of ${target}: it may have run in part, or not at all. ` +
        `Check the kill switch and every open position in MT5.${message ? ` Engine: ${message}` : ''}`,
    };
  }
  return {
    kind: 'refused',
    message: `Flatten of ${target} was refused: ${message ?? `the engine answered ${code}.`}`,
  };
}

/** The outcome of an envelope the caller already holds. */
export function flattenOutcome(target: string, envelope: unknown): FlattenOutcome {
  const e = envelope as { status?: unknown; message?: unknown } | null;
  return e?.status === true
    ? flattenQueued(target, typeof e.message === 'string' ? e.message : null)
    : flattenFailure(target, envelope);
}

/** Is this engine path — or assistant operation id, which has no slash — a flatten (emergency, one EA, the fleet)? */
export function isFlattenPath(path: string | null | undefined): boolean {
  const p = path ?? '';
  return p.includes('/')
    ? /\/emergency-flatten\/|\/flatten(?:[/?#]|$)/i.test(p)
    : /flatten/i.test(p);
}

/**
 * What an assistant card that ran a flatten says once it settled, from its recorded result
 * (`{ httpStatus, body: <envelope> }`, possibly cut short). Null when the card ran no flatten.
 */
export function flattenCardOutcome(
  path: string | null | undefined,
  actionStatus: string | null | undefined,
  resultJson: string | null | undefined,
): FlattenOutcome | null {
  if (!isFlattenPath(path) || !resultJson) return null;
  // Dismissed or parked cards ran nothing; their own status says so.
  if (!/^(confirmed|failed|unknown)$/i.test(actionStatus ?? '')) return null;
  const target = 'the positions in this card';
  let result: { httpStatus?: unknown; body?: unknown; error?: unknown } | null = null;
  try {
    result = JSON.parse(resultJson);
  } catch {
    // Cut short by the engine: the code may still be readable, the rest is not.
  }
  if (!result) {
    const code = /"responseCode"\s*:\s*"([^"]+)"/.exec(resultJson)?.[1];
    return flattenFailure(
      target,
      code === FLATTEN_INCOMPLETE_CODE
        ? { responseCode: code, message: 'The list is in the result below.' }
        : null,
    );
  }
  const refusal = text(result.error);
  if (refusal && result.httpStatus === undefined) {
    return { kind: 'refused', message: `The flatten was not sent: ${refusal}` };
  }
  const body = (result.body ?? result) as Record<string, unknown>;
  return flattenOutcome(target, { ...body, httpStatus: result.httpStatus });
}

function read(err: unknown): { code: string | null; http: number | null; message: string | null } {
  const e = (err ?? {}) as Record<string, unknown>;
  const body = (e['error'] && typeof e['error'] === 'object' ? e['error'] : {}) as Record<
    string,
    unknown
  >;
  const http = [e['httpStatus'], e['status']].find((x) => typeof x === 'number') ?? null;
  const code = text(e['code']) ?? text(e['responseCode']) ?? text(body['responseCode']);
  const own = text(e['message']);
  return {
    code: code ?? (http !== null && http >= 400 && http < 500 ? `HTTP ${http}` : null),
    http,
    message:
      text(body['message']) ??
      (own && !/^Http failure|^Request failed$|^Timeout/i.test(own) ? own : null),
  };
}

function text(x: unknown): string | null {
  return typeof x === 'string' && x.trim() ? x.trim() : null;
}
