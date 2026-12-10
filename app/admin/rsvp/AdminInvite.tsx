'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import InvitationCard from '@/components/rsvp/InvitationCard';
import type { CardData } from '@/lib/rsvp/types';

/** Draws one guest's real invitation here, with buttons to download the PDF, email it, or send the link on WhatsApp. */
export function InvitationPanel({ responseId }: { responseId: string }) {
  const [data, setData] = useState<{ card: CardData; fullName: string; email: string; whatsapp: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/rsvp/card?id=${encodeURIComponent(responseId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) setError(d.error || 'Could not load the invitation.');
        else setData(d);
      })
      .catch(() => live && setError('Could not reach the server.'));
    return () => {
      live = false;
    };
  }, [responseId]);

  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (!data) return <p className="hint">Preparing the invitation…</p>;
  return <InvitationCard card={data.card} admin={{ responseId, email: data.email, whatsapp: data.whatsapp, name: data.fullName }} />;
}

type Person = { fullName: string; child: boolean; email: string; whatsapp: string };

/** Admin: create an invitation for someone who has not used the RSVP form, then send it. */
export function GenerateInvitation() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ id: string; reference: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/rsvp/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, whatsapp, guests: people.map((p) => ({ fullName: p.fullName, category: p.child ? 'child' : 'adult', email: p.child ? '' : p.email, whatsapp: p.child ? '' : p.whatsapp })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create the invitation.');
      setCreated({ id: data.id, reference: data.reference });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the invitation.');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCreated(null);
    setFullName('');
    setEmail('');
    setWhatsapp('');
    setPeople([]);
    setError('');
  }

  return (
    <div className="admin-card">
      <div className="table-head">
        <h2>Generate &amp; send an invitation</h2>
        <button type="button" className="btn" onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'New invitation'}</button>
      </div>
      <p className="hint">For anyone who has not used the RSVP form: enter their details, and the site makes their personal five-page invitation with a unique QR code. Then download it, email it, or send it on WhatsApp. People who RSVP themselves get theirs automatically.</p>

      {open && !created && (
        <form className="gen-form" onSubmit={submit}>
          <label htmlFor="g-name">Full name</label>
          <input id="g-name" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} required placeholder="First and last name" />
          <div className="rf-two">
            <div><label htmlFor="g-email">Email</label><input id="g-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            <div><label htmlFor="g-wa">WhatsApp</label><input id="g-wa" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} required placeholder="0712 345 678" /></div>
          </div>
          <label>People coming with them (full names)</label>
          {people.map((p, i) => (
            <div key={i} className="gen-person">
              <input value={p.fullName} maxLength={100} placeholder={`Guest ${i + 2} full name`} aria-label={`Guest ${i + 2} full name`} onChange={(e) => setPeople((a) => a.map((x, j) => (j === i ? { ...x, fullName: e.target.value } : x)))} />
              <label className="gen-child"><input type="checkbox" checked={p.child} onChange={(e) => setPeople((a) => a.map((x, j) => (j === i ? { ...x, child: e.target.checked } : x)))} /> child</label>
              <button type="button" className="linklike" onClick={() => setPeople((a) => a.filter((_, j) => j !== i))}>Remove</button>
              {!p.child && (
                <>
                  <input type="email" value={p.email} placeholder="Their email (adults reply for themselves)" aria-label={`Guest ${i + 2} email`} onChange={(e) => setPeople((a) => a.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
                  <input value={p.whatsapp} placeholder="Their WhatsApp, e.g. 0712 345 678" aria-label={`Guest ${i + 2} WhatsApp`} onChange={(e) => setPeople((a) => a.map((x, j) => (j === i ? { ...x, whatsapp: e.target.value } : x)))} />
                </>
              )}
            </div>
          ))}
          {people.length < 11 && <button type="button" className="btn" onClick={() => setPeople((a) => [...a, { fullName: '', child: false, email: '', whatsapp: '' }])}>+ Add a guest</button>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <p><button className="btn solid" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Generate invitation'}</button></p>
        </form>
      )}

      {open && created && (
        <div>
          <p className="notice ok">Invitation {created.reference} created. Download it, or send it now:</p>
          <InvitationPanel responseId={created.id} />
          <p><button type="button" className="btn" onClick={reset}>Create another</button></p>
        </div>
      )}
    </div>
  );
}

/** An adult companion listed on someone else's RSVP: create their OWN invitation (own QR, own room booking), then send it. */
export function InviteCompanion({ guestRowId, fullName, email, whatsapp, invitedResponseId }: { guestRowId: string; fullName: string; email: string; whatsapp: string; invitedResponseId: string | null }) {
  const router = useRouter();
  const [id, setId] = useState<string | null>(invitedResponseId);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');

  async function create() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/rsvp/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, whatsapp, guests: [], fromGuestRowId: guestRowId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create the invitation.');
      setId(data.id);
      setShow(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the invitation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="invite-companion">
      {id ? (
        <button type="button" className="linklike" onClick={() => setShow((v) => !v)}>{show ? 'Hide their invitation' : 'Their invitation: PDF, email, WhatsApp'}</button>
      ) : (
        <button type="button" className="btn" onClick={create} disabled={busy}>{busy ? 'Creating…' : 'Create & send their invitation'}</button>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {id && show && <div className="invite-slot"><InvitationPanel responseId={id} /></div>}
    </div>
  );
}
