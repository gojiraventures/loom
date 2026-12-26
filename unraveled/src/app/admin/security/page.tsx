'use client';

/**
 * Two-step login for approving releases (Mike, 26 Dec). An authenticator app on a phone or a password
 * manager gives a 6-digit code; the database will not accept an approval without it. Taking things
 * down never needs it.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createBrowserSupabaseClient } from '@/lib/supabase';
import '../releases/releases.css';

interface Factor { id: string; friendly_name?: string; status: string; created_at: string }

export default function SecurityPage() {
  const [sb] = useState(() => createBrowserSupabaseClient());
  const [factors, setFactors] = useState<Factor[]>([]);
  const [level, setLevel] = useState<string>('');
  const [enrolling, setEnrolling] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [name, setName] = useState('Phone');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function refresh() {
    const [{ data: f }, { data: l }] = await Promise.all([sb.auth.mfa.listFactors(), sb.auth.mfa.getAuthenticatorAssuranceLevel()]);
    setFactors((f?.all ?? []).filter((x) => x.factor_type === 'totp') as Factor[]);
    setLevel(l?.currentLevel ?? '');
  }
  useEffect(() => { const t = setTimeout(() => { void refresh(); }, 0); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setMsg(null);
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${name} ${new Date().toISOString().slice(0, 10)}` });
    if (error || !data) { setMsg({ ok: false, text: error?.message ?? 'Could not start.' }); return; }
    setEnrolling({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function verify() {
    if (!enrolling) return;
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: enrolling.id, code: code.trim() });
    if (error) { setMsg({ ok: false, text: `That code did not work: ${error.message}` }); return; }
    setEnrolling(null); setCode(''); setMsg({ ok: true, text: 'Two-step login is on for this device.' }); await refresh();
  }

  const verified = factors.filter((f) => f.status === 'verified');
  return (
    <main className="rel">
      <section className="rel-card">
        <span className="rel-kicker"><Link href="/admin/releases">Releases</Link> · Security</span>
        <h1>Two-step login</h1>
        <p>Approving a release, signing off a claim and undoing a release each ask for a 6-digit code from an authenticator app. Hiding a report or a section never does, so you can always take something down.</p>
        <p className="rel-small">This session: {level === 'aal2' ? 'two-step confirmed' : 'password or Google only'}.</p>
      </section>

      <section className="rel-card">
        <h2>Your devices ({verified.length})</h2>
        {verified.length === 0 ? <p>None yet. Approving is not possible until you add one.</p> : (
          <ul className="rel-list">{verified.map((f) => <li key={f.id}>{f.friendly_name ?? 'Authenticator'} · added {f.created_at.slice(0, 10)}</li>)}</ul>
        )}
        {verified.length === 1 && <p className="rel-warn">Add a second device too (a password manager such as 1Password or Apple Passwords works), so losing your phone doesn&apos;t lock you out of approving.</p>}
        {!enrolling ? (
          <div className="rel-btns">
            <label style={{ minWidth: 200 }}>Name this device<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="rel-primary" onClick={start}>Add a device</button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            <p>Scan this with your authenticator app, or type the key below into it. Then enter the 6-digit code it shows.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={enrolling.qr} alt="QR code for your authenticator app" width={200} height={200} style={{ background: '#fff' }} />
            <p className="rel-small">Key: <code>{enrolling.secret}</code></p>
            <div className="rel-code">
              <label>Code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></label>
              <button className="rel-primary" disabled={code.trim().length < 6} onClick={verify}>Turn on</button>
              <button onClick={async () => { await sb.auth.mfa.unenroll({ factorId: enrolling.id }); setEnrolling(null); }}>Cancel</button>
            </div>
          </div>
        )}
        {msg && <p className={msg.ok ? 'rel-done' : 'rel-error'} role="status">{msg.text}</p>}
      </section>

      <section className="rel-card">
        <h2>Alerts</h2>
        <p>Alerts and the daily note go to <b>mikeburnsinnovate@gmail.com</b>, sent by the live site.</p>
        <div className="rel-btns">
          <button onClick={async () => {
            setMsg(null);
            const r = await fetch('/api/admin/release-watch-test', { method: 'POST' });
            const j = await r.json().catch(() => ({})) as { ok?: boolean; to?: string; error?: string };
            setMsg(j.ok ? { ok: true, text: `Test alert sent to ${j.to}. Check your inbox (and spam).` }
              : { ok: false, text: `The test alert failed: ${j.error ?? r.status}. The newsletter and feedback emails use the same key, so they are failing too.` });
          }}>Send me a test alert</button>
        </div>
      </section>

      <section className="rel-card">
        <h2>If you lose access</h2>
        <ol className="rel-list">
          <li>Use your second device. That&apos;s why there should be two.</li>
          <li>You can still hide any report or section with your normal login. Nothing harmful has to stay up while you sort it out.</li>
          <li>If both devices are gone: sign in to supabase.com with your own Supabase account, open the unraveled project, go to Authentication → Users, open your user and remove its two-step factors. Then sign in here and add new devices. Removing factors is owner access: do it only yourself.</li>
        </ol>
      </section>
    </main>
  );
}
