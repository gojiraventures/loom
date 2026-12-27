'use client';

/**
 * Every decision on the approval screen goes from Mike's own logged-in browser straight to the
 * database (release_one, release_batch, decide_signoff, take_down_report, hide_section,
 * undo_release). The database checks his account, and two-step login for anything that can put words
 * on a live page; the site's server cannot approve anything.
 */
import { useState } from 'react';
import { verifyHidden, verifyTakenDown } from '@/lib/gate/live-check';
import { useRouter } from 'next/navigation';
import { createBrowserSupabaseClient } from '@/lib/supabase';

type SB = ReturnType<typeof createBrowserSupabaseClient>;

async function twoStepState(sb: SB): Promise<'ok' | 'needs_code' | 'not_set_up'> {
  const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel === 'aal2') return 'ok';
  const { data: f } = await sb.auth.mfa.listFactors();
  return f?.totp?.length ? 'needs_code' : 'not_set_up';
}

/** Runs an action, asking for the two-step code first when it needs one. */
function useDecision() {
  const router = useRouter();
  const [sb] = useState(() => createBrowserSupabaseClient());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [askCode, setAskCode] = useState<null | (() => Promise<void>)>(null);
  const [code, setCode] = useState('');

  /** `verify`: after success, checks the live page; a returned message is shown as an error (Mike, 27 Dec). */
  async function run(fn: (sb: SB) => PromiseLike<{ error: { message: string } | null }>, doneText: string, twoStep: boolean, verify?: () => Promise<string | null>) {
    setError(null); setDone(null);
    const go = async () => {
      setBusy(true);
      const { error } = await fn(sb);
      if (error) { setBusy(false); setError(error.message); return; }
      if (verify) {
        setDone(`${doneText} Checking the live page…`);
        const problem = await verify().catch((e: Error) => `Could not check the live page: ${e.message}. Check it yourself.`);
        setBusy(false);
        if (problem) { setDone(null); setError(problem); router.refresh(); return; }
        setDone(`${doneText} Confirmed on the live page.`); router.refresh(); return;
      }
      setBusy(false);
      setDone(doneText); router.refresh();
    };
    if (twoStep) {
      const st = await twoStepState(sb);
      if (st === 'not_set_up') { setError('Two-step login is not set up on your account yet. Set it up at Admin → Two-step login, then come back.'); return; }
      if (st === 'needs_code') { setAskCode(() => go); return; }
    }
    await go();
  }

  async function submitCode() {
    setError(null);
    const { data: f } = await sb.auth.mfa.listFactors();
    const factor = f?.totp?.[0];
    if (!factor) { setError('No two-step device found.'); return; }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    if (error) { setError(`That code did not work: ${error.message}`); return; }
    const next = askCode; setAskCode(null); setCode('');
    await next?.();
  }

  const prompt = askCode && (
    <div className="rel-code">
      <label>Two-step code from your authenticator app
        <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
      </label>
      <button className="rel-primary" onClick={submitCode} disabled={code.trim().length < 6}>Confirm</button>
      <button onClick={() => { setAskCode(null); setCode(''); }}>Cancel</button>
    </div>
  );
  const status = <>{error && <p className="rel-error" role="alert">{error}</p>}{done && <p className="rel-done" role="status">{done}</p>}</>;
  return { run, busy, prompt, status, sb };
}

export function ApproveButton({ candidateId, title, ready, blockedReason }: { candidateId: string; title: string; ready: boolean; blockedReason: string | null }) {
  const d = useDecision();
  return (
    <div>
      <div className="rel-btns">
        <button className="rel-primary" disabled={!ready || d.busy}
          onClick={() => d.run((sb) => sb.rpc('release_one', { cand: candidateId, batch_label: `screen: ${title}` }), 'Released. The live page now shows this version.', true)}>
          Approve and release
        </button>
      </div>
      {!ready && blockedReason && <p className="rel-small">{blockedReason}</p>}
      {d.prompt}{d.status}
    </div>
  );
}

export function SignOff({ runId, claimKey, current }: { runId: string; claimKey: string; current: string | null }) {
  const d = useDecision();
  const choose = (choice: 'accept' | 'cut' | 'send_back', text: string) =>
    d.run((sb) => sb.rpc('decide_signoff', { run: runId, claim: claimKey, choice }), text, true);
  return (
    <div>
      <div className="rel-btns" role="group" aria-label="Your decision on this claim">
        <button className={current === 'accept' ? 'rel-chosen' : ''} disabled={d.busy} onClick={() => choose('accept', 'Accepted, with your name and the date.')}>I accept this claim</button>
        <button className={current === 'cut' ? 'rel-chosen' : ''} disabled={d.busy} onClick={() => choose('cut', 'Marked to cut. This version stays blocked; a new version without the claim goes through the gate.')}>Cut the claim</button>
        <button className={current === 'send_back' ? 'rel-chosen' : ''} disabled={d.busy} onClick={() => choose('send_back', 'Sent back. This version stays blocked.')}>Send back</button>
      </div>
      {d.prompt}{d.status}
    </div>
  );
}

export function BatchApprove({ items }: { items: { id: string; title: string }[] }) {
  const d = useDecision();
  if (!items.length) return null;
  return (
    <div className="rel-agree">
      <p>{items.length === 1 ? 'Approve this report. It has no sign-offs waiting and the gate passed it.' : `Approve these ${items.length} reports. They have no sign-offs waiting and the gate passed each one.`}{' '}Each goes live at its own exact version, the one checked by the gate. If any report has changed since then, nothing in this batch goes live.</p>
      <ul className="rel-list">{items.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
      <div className="rel-btns">
        <button className="rel-primary" disabled={d.busy}
          onClick={() => d.run((sb) => sb.rpc('release_batch', { cands: items.map((i) => i.id), batch_label: `screen batch ${new Date().toISOString().slice(0, 16)}` }), `Released ${items.length} reports.`, true)}>
          Approve all {items.length}
        </button>
      </div>
      {d.prompt}{d.status}
    </div>
  );
}

export function TakeDown({ dossierId, slug, sections, undo }: {
  dossierId: string; slug: string | null; sections: { path: string; where: string; text?: string }[];
  undo: { possible: boolean; warnings: string[] };
}) {
  const d = useDecision();
  const [path, setPath] = useState(sections[0]?.path ?? '');
  const [reason, setReason] = useState('');
  const [confirmUndo, setConfirmUndo] = useState(false);
  return (
    <div className="rel-takedown">
      <label>Reason (kept in the log)
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. false date in finding 3" />
      </label>
      <div className="rel-btns">
        <button className="rel-danger" disabled={d.busy || !reason.trim()}
          onClick={() => d.run((sb) => sb.rpc('take_down_report', { dossier: dossierId, reason }), 'Report taken down. It cannot come back without the gate and your approval.', false,
            slug ? () => verifyTakenDown(slug) : undefined)}>
          Hide this report
        </button>
      </div>
      <div className="rel-btns">
        <select value={path} onChange={(e) => setPath(e.target.value)} aria-label="Section to hide">
          {sections.map((s) => <option key={s.path} value={s.path}>{s.where}</option>)}
        </select>
        <button className="rel-danger" disabled={d.busy || !reason.trim() || !path}
          onClick={() => {
            const text = sections.find((x) => x.path === path)?.text;
            d.run((sb) => sb.rpc('hide_section', { dossier: dossierId, path, reason }), 'Section hidden.', false,
              slug && text ? () => verifyHidden(slug, text) : undefined);
          }}>
          Hide this section
        </button>
      </div>
      {undo.possible && (
        <div>
          {undo.warnings.length > 0 && !confirmUndo ? (
            <div className="rel-warn" role="alert">
              <p><b>The older version holds a claim removed as false:</b></p>
              <ul className="rel-list">{undo.warnings.map((w) => <li key={w}>&ldquo;{w}&rdquo;</li>)}</ul>
              <p>Hiding the section with the problem is safer than undoing. Use &ldquo;Hide this section&rdquo; above, or undo anyway.</p>
              <button className="rel-danger" onClick={() => setConfirmUndo(true)}>Undo anyway…</button>
            </div>
          ) : (
            <button className="rel-danger" disabled={d.busy}
              onClick={() => d.run((sb) => sb.rpc('undo_release', { dossier: dossierId }), 'Undone. Sections hidden since that release stay hidden.', true)}>
              Undo the last release
            </button>
          )}
        </div>
      )}
      <p className="rel-small">Hiding needs only your normal login, so you can always take something down. Undo puts older words back on the page, so it asks for your two-step code.</p>
      {d.prompt}{d.status}
    </div>
  );
}
