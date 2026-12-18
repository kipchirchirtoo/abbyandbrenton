'use client';

import { Fragment, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ResponseRecord } from '@/lib/rsvp/store';
import type { RsvpMode } from '@/lib/rsvp/config';
import { GenerateInvitation, InvitationPanel, InviteCompanion } from './AdminInvite';

export type LinkedBooking = { reference: string; status: string; roomName: string; rooms: number; total: number; note: string | null; noRoom: boolean };
type Props = { records: ResponseRecord[]; linked: Record<string, LinkedBooking>; mode: RsvpMode; open: boolean; closesAt: number };
const bookingPill: Record<string, string> = { paid: 'accepted', pending: 'pending', review: 'sent', failed: 'declined', cancelled: 'revoked' };

const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDay = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const stayPill: Record<string, string> = { pending: 'pending', confirmed: 'accepted', declined: 'declined', cancelled: 'revoked' };

function matches(r: ResponseRecord, q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, '');
  const hay = [r.fullName, r.email, r.reference, ...r.guests.map((g) => g.fullName)].join(' ').toLowerCase();
  return hay.includes(needle) || (digits.length >= 4 && r.whatsapp.replace(/\D/g, '').includes(digits));
}

export default function RsvpAdmin({ records, linked, mode, open, closesAt }: Props) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [inviteFor, setInviteFor] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [converted, setConverted] = useState<{ id: string; payUrl: string; waLink: string; emailed: boolean } | null>(null);

  async function convert(responseId: string) {
    if (!confirm('Create an unpaid booking from this legacy request, hold the rooms for 30 minutes, and get a payment link to send the guest? The old request is left as it is.')) return;
    setBusy(responseId + 'conv');
    setMsg(null);
    try {
      const res = await fetch('/api/admin/rsvp/convert-stay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responseId }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setConverted({ id: responseId, payUrl: data.payUrl, waLink: data.waLink, emailed: !!data.emailed });
        setMsg({ ok: true, text: `Booking ${data.reference} created.${data.emailed ? ' The payment link was emailed to the guest.' : ' Email is not configured, so send the link on WhatsApp below.'}` });
        router.refresh();
      } else setMsg({ ok: false, text: data.error || 'Could not convert the request.' });
    } catch {
      setMsg({ ok: false, text: 'Could not reach the server.' });
    } finally {
      setBusy('');
    }
  }

  const shown = useMemo(
    () =>
      records.filter((r) => {
        if (!matches(r, q)) return false;
        if (filter === 'attending') return r.attending;
        if (filter === 'declined') return !r.attending;
        if (filter === 'stay') return !!r.stay;
        if (filter === 'stay-pending') return r.stay?.status === 'pending';
        return true;
      }),
    [records, q, filter],
  );

  async function call(url: string, body: unknown, ok: string, key: string) {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      setMsg(res.ok ? { ok: true, text: ok } : { ok: false, text: data.error || 'That did not work.' });
      if (res.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: 'Could not reach the server.' });
    } finally {
      setBusy('');
    }
  }

  /** Sends the WhatsApp invitation to every attending guest in the current list (use the filter/search first), one by one. */
  async function whatsappAll() {
    const targets = shown.filter((r) => r.attending && r.whatsapp.replace(/\D/g, '').length >= 8);
    if (targets.length === 0) { setMsg({ ok: false, text: 'No attending guests with a WhatsApp number in this list.' }); return; }
    if (!confirm(`Send the WhatsApp invitation to ${targets.length} guest${targets.length === 1 ? '' : 's'} now? Each one gets a new private link, and any link sent earlier to them stops working.`)) return;
    setBusy('wa-all');
    setMsg(null);
    let sent = 0;
    const failed: string[] = [];
    for (const r of targets) {
      try {
        const res = await fetch('/api/admin/rsvp/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responseId: r.id }) });
        const data = await res.json().catch(() => ({}));
        if (res.ok) sent++;
        else if (res.status === 503) { setMsg({ ok: false, text: data.error || 'WhatsApp is not connected yet.' }); setBusy(''); return; }
        else failed.push(`${r.fullName} (${data.error || 'failed'})`);
      } catch {
        failed.push(`${r.fullName} (network)`);
      }
    }
    setMsg({ ok: failed.length === 0, text: `WhatsApp sent to ${sent} of ${targets.length}.${failed.length ? ` Failed: ${failed.slice(0, 4).join('; ')}${failed.length > 4 ? ` and ${failed.length - 4} more` : ''}.` : ''}` });
    setBusy('');
  }

  const closesLabel = new Date(closesAt).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'long', timeStyle: 'medium' });

  return (
    <>
      <div className="admin-card">
        <h2>RSVP status: {open ? 'Open' : 'Closed'}</h2>
        <p className="hint">
          {mode === 'auto' && `Following the deadline: RSVPs ${open ? 'close' : 'closed'} at the end of 30 December 2026 (Nairobi time; ${closesLabel} is the cut-off instant).`}
          {mode === 'open' && 'Manually reopened: RSVPs stay open regardless of the deadline until you switch back.'}
          {mode === 'closed' && 'Manually closed: new RSVPs are refused by the server, regardless of the deadline.'}
        </p>
        <div className="mode-row">
          {([
            ['auto', 'Follow the deadline'],
            ['open', 'Reopen RSVPs'],
            ['closed', 'Close RSVPs now'],
          ] as const).map(([m, label]) => (
            <button key={m} className={`btn${mode === m ? ' solid' : ''}`} disabled={busy === 'mode' || mode === m} onClick={() => call('/api/admin/rsvp/settings', { mode: m }, 'RSVP setting updated.', 'mode')}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <GenerateInvitation />

      {msg && <p className={msg.ok ? 'notice' : 'form-error'} role="status">{msg.text}</p>}

      <div className="admin-card table-wrap">
        <div className="table-head">
          <h2>All RSVPs ({shown.length}) <small className="hint">· {shown.reduce((n, r) => n + (r.attending ? r.guests.length : 0), 0)} guests attending, plus-ones included</small></h2>
          <div className="head-tools">
            <input type="search" placeholder="Search name, phone, email or reference" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search RSVPs" />
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
              <option value="all">Everyone</option>
              <option value="attending">Attending</option>
              <option value="declined">Declined</option>
              <option value="stay">Wants accommodation</option>
              <option value="stay-pending">Accommodation pending</option>
            </select>
            <a className="btn" href="/api/admin/rsvp/export">Export CSV</a>
            <a className="btn solid" href="/api/admin/rsvp/export-pdf">Export PDF</a>
            <button type="button" className="btn solid" onClick={whatsappAll} disabled={busy !== ''}>{busy === 'wa-all' ? 'Sending on WhatsApp…' : 'WhatsApp invitations to all'}</button>
            <a className="btn" href="/admin/rsvp/print" target="_blank" rel="noopener">Print check-in list</a>
          </div>
        </div>

        <table>
          <thead>
            <tr><th>Reference</th><th>Primary guest</th><th>Contact</th><th>RSVP</th><th>Party</th><th>Accommodation</th><th>Check-in</th><th></th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={8} className="hint">No RSVPs match.</td></tr>}
            {shown.map((r) => {
              const inCount = r.guests.filter((g) => g.checkedInAt).length;
              const isOpen = expanded === r.id;
              return (
                <Fragment key={r.id}>
                  <tr>
                    <td><b>{r.reference}</b><br /><small>{fmtDateTime(r.submittedAt)}</small></td>
                    <td>
                      {r.fullName}
                      {r.attending && r.guests.filter((g) => !g.isPrimary).map((g) => (
                        <div key={g.id} className="plus-one"><small>+ {g.fullName} <span className="hint">· {g.category}{g.checkedInAt ? ' · checked in' : ''}</span></small></div>
                      ))}
                      {r.message && <><br /><small className="row-message">💬 “{r.message.length > 90 ? r.message.slice(0, 90) + '…' : r.message}”</small></>}
                    </td>
                    <td><a href={`mailto:${r.email}`}>{r.email}</a><br /><a href={`https://wa.me/${r.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">{r.whatsapp}</a></td>
                    <td><span className={`pill ${r.attending ? 'accepted' : 'declined'}`}>{r.attending ? 'Attending' : 'Declined'}</span></td>
                    <td>{r.attending ? <>{r.adults + r.children}<br /><small>{r.adults}A{r.children ? ` · ${r.children}C` : ''}</small></> : '—'}</td>
                    <td>
                      {linked[r.id] ? (
                        <>
                          {linked[r.id].roomName} × {linked[r.id].rooms}<br />
                          <span className={`pill ${bookingPill[linked[r.id].status] ?? ''}`}>{linked[r.id].noRoom ? 'paid: no room' : linked[r.id].status}</span> <small>KES {linked[r.id].total.toLocaleString('en-KE')}</small>
                        </>
                      ) : r.stay ? (
                        <>
                          <small>Legacy request</small><br />
                          {r.stay.roomName} × {r.stay.units}<br />
                          <span className={`pill ${stayPill[r.stay.status]}`}>{r.stay.status}</span> <small>KES {r.stay.estimatedAmount.toLocaleString('en-KE')}</small>
                        </>
                      ) : '—'}
                    </td>
                    <td>{r.attending ? `${inCount}/${r.guests.length}` : '—'}</td>
                    <td className="actions"><button className="linklike" onClick={() => setExpanded(isOpen ? null : r.id)}>{isOpen ? 'Hide' : 'Details'}</button></td>
                  </tr>
                  {isOpen && (
                    <tr className="detail-row">
                      <td colSpan={8}>
                        <div className="detail-grid">
                          <div>
                            <h3>People</h3>
                            {r.attending ? (
                              <ul className="plain">
                                {r.guests.map((g) => (
                                  <li key={g.id}>
                                    {g.fullName} <small>· {g.category}{g.isPrimary ? ' · primary' : ''}{g.dietary ? ` · ${g.dietary}` : ''}</small>
                                    {g.checkedInAt && <span className="pill accepted"> in {fmtDateTime(g.checkedInAt)}</span>}
                                    {!g.isPrimary && g.category === 'adult' && (
                                      g.email && g.whatsapp ? (
                                        <div className="guest-contact">
                                          <small><a href={`mailto:${g.email}`}>{g.email}</a> · <a href={`https://wa.me/${g.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">{g.whatsapp}</a></small>
                                          <InviteCompanion guestRowId={g.id} fullName={g.fullName} email={g.email} whatsapp={g.whatsapp} invitedResponseId={g.invitedResponseId} />
                                        </div>
                                      ) : <div className="guest-contact"><small className="hint">No contact details given (earlier RSVP).</small></div>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            ) : <p className="hint">Declined.</p>}
                            {r.dietary && <p><b>Dietary:</b> {r.dietary}</p>}
                            {r.accessibility && <p><b>Accessibility:</b> {r.accessibility}</p>}
                            {r.specialRequests && <p><b>Requests:</b> {r.specialRequests}</p>}
                            <p><b>Message to the couple:</b> {r.message ? <>“{r.message}”</> : <span className="hint">none left</span>}</p>
                          </div>
                          <div>
                            <h3>Accommodation</h3>
                            {linked[r.id] && (
                              <div>
                                <p><b>Room booking {linked[r.id].reference}</b>: {linked[r.id].roomName} × {linked[r.id].rooms} · KES {linked[r.id].total.toLocaleString('en-KE')} <span className={`pill ${bookingPill[linked[r.id].status] ?? ''}`}>{linked[r.id].status}</span></p>
                                {linked[r.id].noRoom && <p className="form-error"><b>Paid — no room, refund or reassign.</b> The guest paid after the room hold expired and the units were gone.</p>}
                                {linked[r.id].note && !linked[r.id].noRoom && <p><small className="warn">{linked[r.id].note}</small></p>}
                              </div>
                            )}
                            {r.stay ? (
                              <>
                                <p><b>Legacy request</b> (old RSVP form, left untouched)</p>
                                <p>{r.stay.roomName} × {r.stay.units} · {fmtDay(r.stay.checkIn)} → {fmtDay(r.stay.checkOut)}</p>
                                <p><b>{r.stay.occupantsCount}</b> staying: {r.stay.occupantNames.join(', ')}</p>
                                <p>Estimated KES {r.stay.estimatedAmount.toLocaleString('en-KE')} <small>(KES {r.stay.unitPrice.toLocaleString('en-KE')} per unit per night)</small></p>
                                {r.stay.specialRequests && <p><b>Requests:</b> {r.stay.specialRequests}</p>}
                                <div className="mode-row">
                                  {(['confirmed', 'declined', 'cancelled', 'pending'] as const).map((s) => (
                                    <button key={s} className="btn" disabled={busy === r.id + s || r.stay!.status === s} onClick={() => call('/api/admin/rsvp/stay', { responseId: r.id, status: s }, `Marked ${s}.`, r.id + s)}>
                                      {s === 'pending' ? 'Back to pending' : s === 'confirmed' ? 'Confirm' : s === 'declined' ? 'Decline' : 'Cancel'}
                                    </button>
                                  ))}
                                </div>
                                {!linked[r.id] && (
                                  <p>
                                    <button className="btn solid" disabled={busy === r.id + 'conv'} onClick={() => convert(r.id)}>{busy === r.id + 'conv' ? 'Creating…' : 'Convert to booking & send payment link'}</button>
                                  </p>
                                )}
                                {converted?.id === r.id && (
                                  <p>
                                    <a className="btn" href={converted.waLink} target="_blank" rel="noopener noreferrer">Send link on WhatsApp</a>{' '}
                                    <small>{converted.payUrl}</small>
                                  </p>
                                )}
                              </>
                            ) : !linked[r.id] ? <p className="hint">No accommodation requested.</p> : null}
                            {r.attending && (
                              <p>
                                <button className="btn" disabled={busy === r.id + 'mail'} onClick={() => call('/api/admin/rsvp/resend', { responseId: r.id }, `Invitation link emailed to ${r.email}.`, r.id + 'mail')}>
                                  Email invitation link
                                </button>
                                <small className="hint"> {r.emailSentAt ? `Last emailed ${fmtDateTime(r.emailSentAt)}` : 'Not emailed yet'}</small>
                              </p>
                            )}
                            {r.attending && (
                              <p><button className="btn solid" onClick={() => setInviteFor(inviteFor === r.id ? null : r.id)}>{inviteFor === r.id ? 'Hide invitation' : 'Invitation: PDF, email, WhatsApp'}</button></p>
                            )}
                          </div>
                        </div>
                        {inviteFor === r.id && <div className="invite-slot"><InvitationPanel responseId={r.id} /></div>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
