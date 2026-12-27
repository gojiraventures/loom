/**
 * One press on the approval screen, start to finish (Mike, 27 Dec: "every press must end in a clear
 * 'Done' or a clear reason why not"). Kept free of React so it can be tested end to end against a
 * copy of the database with the live login and two-step rules.
 */
export interface DecisionClient {
  auth: {
    getUser(): PromiseLike<{ data: { user: { email?: string | null } | null }; error?: { message: string } | null }>;
    mfa: {
      getAuthenticatorAssuranceLevel(): PromiseLike<{ data: { currentLevel: string | null } | null; error?: { message: string } | null }>;
      listFactors(): PromiseLike<{ data: { totp?: { id: string }[] } | null; error?: { message: string } | null }>;
      challengeAndVerify(p: { factorId: string; code: string }): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}
export type Outcome = { kind: 'done'; text: string } | { kind: 'refused'; reason: string } | { kind: 'needs_code' };
type Act<C> = (sb: C) => PromiseLike<{ error: { message: string } | null }>;

export const TIMEOUT_MS = 30_000;
const NOTHING = 'Nothing was changed.';

function withTimeout<T>(p: PromiseLike<T>, ms: number, what: string): Promise<T> {
  return Promise.race([Promise.resolve(p), new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} did not answer within ${Math.round(ms / 1000)} seconds`)), ms))]);
}

/** Two-step state of the signed-in account; a failure to find out is a reason, not a silent stop. */
export async function twoStepState(sb: DecisionClient, ms = TIMEOUT_MS): Promise<'ok' | 'needs_code' | 'not_set_up' | 'signed_out'> {
  const { data: u } = await withTimeout(sb.auth.getUser(), ms, 'The login service');
  if (!u?.user) return 'signed_out';
  const { data } = await withTimeout(sb.auth.mfa.getAuthenticatorAssuranceLevel(), ms, 'The login service');
  if (data?.currentLevel === 'aal2') return 'ok';
  const { data: f } = await withTimeout(sb.auth.mfa.listFactors(), ms, 'The login service');
  return f?.totp?.length ? 'needs_code' : 'not_set_up';
}

/**
 * Runs the action. Returns "needs_code" when two-step login must be confirmed first (call
 * `withCode` with the code); otherwise always a clear done or a clear reason, including when the
 * network fails or nothing answers.
 */
export async function decide<C extends DecisionClient>(sb: C, act: Act<C>, opts: { doneText: string; twoStep: boolean; verify?: () => Promise<string | null>; ms?: number }): Promise<Outcome> {
  const ms = opts.ms ?? TIMEOUT_MS;
  try {
    const st = await twoStepState(sb, ms);
    if (st === 'signed_out') return { kind: 'refused', reason: `You are not signed in (or your login has expired). Sign in again, then press the button again. ${NOTHING}` };
    if (opts.twoStep) {
      if (st === 'not_set_up') return { kind: 'refused', reason: `Two-step login is not set up on this account. Set it up at Admin → Two-step login, then come back. ${NOTHING}` };
      // A fresh code for every release, even when two-step was confirmed earlier (Mike, 27 Dec).
      return { kind: 'needs_code' };
    }
    return await perform(sb, act, opts, ms);
  } catch (e) {
    return { kind: 'refused', reason: `It did not go through: ${(e as Error).message}. ${NOTHING} Try again; if it keeps failing, tell Claude.` };
  }
}

/** After the two-step code: confirm it, then run the action. */
export async function withCode<C extends DecisionClient>(sb: C, code: string, act: Act<C>, opts: { doneText: string; verify?: () => Promise<string | null>; ms?: number }): Promise<Outcome> {
  const ms = opts.ms ?? TIMEOUT_MS;
  try {
    if (!/^\d{6}$/.test(code.trim())) return { kind: 'refused', reason: `The code must be the 6 digits from your authenticator app. ${NOTHING}` };
    const { data: f } = await withTimeout(sb.auth.mfa.listFactors(), ms, 'The login service');
    const factor = f?.totp?.[0];
    if (!factor) return { kind: 'refused', reason: `No two-step device was found on this account. ${NOTHING}` };
    const { error } = await withTimeout(sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() }), ms, 'The login service');
    if (error) return { kind: 'refused', reason: `That code was not accepted (${error.message}). Codes change every 30 seconds: use the current one. ${NOTHING}` };
    return await perform(sb, act, opts, ms);
  } catch (e) {
    return { kind: 'refused', reason: `It did not go through: ${(e as Error).message}. ${NOTHING} Try again; if it keeps failing, tell Claude.` };
  }
}

async function perform<C>(sb: C, act: Act<C>, opts: { doneText: string; verify?: () => Promise<string | null> }, ms: number): Promise<Outcome> {
  const { error } = await withTimeout(act(sb), ms, 'The database');
  if (error) return { kind: 'refused', reason: `Refused: ${error.message} ${NOTHING}` };
  if (opts.verify) {
    const problem = await opts.verify().catch((e: Error) => `Done in the database, but the live page could not be checked: ${e.message}. Check it yourself.`);
    if (problem) return { kind: 'refused', reason: problem };
    return { kind: 'done', text: `${opts.doneText} Confirmed on the live page.` };
  }
  return { kind: 'done', text: opts.doneText };
}
