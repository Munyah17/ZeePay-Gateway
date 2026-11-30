/**
 * Error sanitisation for API responses.
 *
 * Raw `error.message` strings leak internals — Supabase column names,
 * provider payloads, stack fragments. Log the real error server-side
 * and return a generic message to the client.
 */

const PUBLIC_MESSAGES: [RegExp, string][] = [
  [/not found/i, 'Resource not found'],
  [/invalid|validation|must be|required/i, 'Invalid request'],
  [/unauthor|forbidden|permission/i, 'Not authorised'],
  [/duplicate|unique|already exists/i, 'Resource already exists'],
];

/**
 * Map an unknown thrown value to a client-safe message. Well-known
 * domain errors keep a readable message; everything else collapses
 * to a generic string so internals never reach the wire.
 */
export function publicErrorMessage(error: unknown, fallback = 'Request failed'): string {
  if (!(error instanceof Error)) return fallback;
  const msg = error.message || '';
  for (const [re, publicMsg] of PUBLIC_MESSAGES) {
    if (re.test(msg)) return publicMsg;
  }
  return fallback;
}
