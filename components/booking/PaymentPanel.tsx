'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gift } from '@/lib/content';
import { kes } from '@/lib/booking-rules';

type Phase = 'waiting' | 'failed' | 'timeout' | 'sold_out' | 'unavailable';
type Props = {
  reference: string;
  total: number;
  phone: string;
  label: string; // e.g. "Villa × 1"
  /** 'waiting' right after the prompt was sent; 'failed' when arriving at an unpaid booking (retry only). */
  start?: 'waiting' | 'failed';
  note?: string;
  paymentReady?: boolean;
  onBack?: () => void;
  backLabel?: string;
  /** When given, a paid / under-review result calls this instead of opening the booking page (used by the RSVP form). */
  onPaid?: (status: 'paid' | 'review') => void;
};

/** The one M-Pesa payment panel: waiting for the PIN, paid, failed, timed out, retry on the same booking, payments unavailable. */
export default function PaymentPanel(p: Props) {
  const [phase, setPhase] = useState<Phase>(p.paymentReady === false ? 'unavailable' : (p.start ?? 'waiting'));
  const [message, setMessage] = useState(p.note ?? '');
  const [phone, setPhone] = useState(p.phone);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  const check = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bookings/status?reference=${encodeURIComponent(p.reference)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!data) return false;
      if (data.status === 'paid' || data.status === 'review') {
        stop();
        if (p.onPaid) p.onPaid(data.status);
        else window.location.href = `/stay/booking/${p.reference}`;
        return true;
      }
      if (data.status === 'failed' || data.status === 'cancelled') {
        stop();
        setMessage(data.paymentNote || 'The M-Pesa payment was cancelled or not completed.');
        setPhase('failed');
        return true;
      }
    } catch {}
    return false;
  }, [p.reference]);

  const poll = useCallback(() => {
    stop();
    let attempts = 0;
    timer.current = setInterval(async () => {
      attempts++;
      const done = await check();
      if (!done && attempts >= 35) {
        stop();
        setMessage('We have not received your M-Pesa PIN confirmation yet.');
        setPhase('timeout');
      }
    }, 3000);
  }, [check]);

  useEffect(() => {
    if (phase === 'waiting') poll();
    return stop;
  }, [phase, poll]);

  async function retry() {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/bookings/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference: p.reference, phone }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setPhase('waiting');
        return;
      }
      if (data.code === 'already_paid') {
        if (p.onPaid) p.onPaid(data.status === 'review' ? 'review' : 'paid');
        else window.location.href = `/stay/booking/${p.reference}`;
        return;
      }
      setMessage(data.error || 'Could not send the M-Pesa prompt. Please try again.');
      setPhase(data.code === 'payments_unavailable' ? 'unavailable' : data.code === 'sold_out' ? 'sold_out' : 'failed');
    } catch {
      setMessage('Connection problem. Please try again.');
      setPhase('failed');
    } finally {
      setBusy(false);
    }
  }

  if (phase === 'waiting') {
    return (
      <div className="internal-stk-waiting" aria-live="polite">
        <div className="pulse-phone-wrap"><span className="pulse-phone-icon">📱</span></div>
        <p className="eyebrow" style={{ color: 'var(--sage-d)', marginBottom: '4px' }}>M-Pesa prompt sent</p>
        <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '2.1rem', margin: '4px 0 6px' }}>Check your phone</h3>
        <p className="hint" style={{ margin: '0 0 14px' }}>{p.label} · Ref <code>{p.reference}</code></p>
        <div className="pay-amount">
          <div><span>Amount</span><strong>{kes(p.total)}</strong></div>
          <div className="pay-sep" />
          <div><span>M-Pesa number</span><strong>{phone}</strong></div>
        </div>
        <div className="stk-steps-box">
          <ol>
            <li>An M-Pesa prompt will appear on your phone now.</li>
            <li>Paybill <strong>{gift.paybill}</strong>, account <strong>{gift.accountNumber}</strong>. The name shown on your phone may differ.</li>
            <li>Enter your <strong>M-Pesa PIN</strong> and press <strong>OK</strong>.</li>
          </ol>
        </div>
        <div className="stk-live-pulse"><span className="live-dot" /><span>Waiting for your PIN…</span></div>
        <div className="pay-actions">
          <button type="button" className="btn solid" onClick={() => check()}>I&apos;ve entered my PIN: check status</button>
          <button type="button" className="linklike" disabled={busy} onClick={retry}>{busy ? 'Sending…' : 'No prompt? Send it again'}</button>
        </div>
      </div>
    );
  }

  const title =
    phase === 'unavailable' ? 'Payments unavailable' : phase === 'sold_out' ? 'Room no longer available' : phase === 'timeout' ? 'Still waiting for payment' : 'Payment not completed';
  return (
    <div className="internal-stk-waiting" role="alert">
      <p className="eyebrow">{p.label} · Ref <code>{p.reference}</code></p>
      <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '2rem', margin: '4px 0 8px' }}>{title}</h3>
      {phase === 'unavailable' ? (
        <p className="notice">Payments are unavailable right now, so we could not send the M-Pesa prompt. Nothing has been charged. Please try again later; your RSVP (if any) is already saved.</p>
      ) : (
        <>
          <p className="form-error">{message || 'No room is booked until the M-Pesa payment completes.'}</p>
          {phase !== 'sold_out' && (
            <>
              <label htmlFor="retry-phone">M-Pesa number</label>
              <input id="retry-phone" type="tel" inputMode="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
              <div className="pay-actions">
                <button type="button" className="btn solid" disabled={busy} onClick={retry}>{busy ? 'Sending…' : `Retry payment · ${kes(p.total)}`}</button>
                {phase === 'timeout' && <button type="button" className="btn" onClick={() => { setPhase('waiting'); }}>I&apos;ve paid: check again</button>}
              </div>
              <p className="hint">Retrying uses the same booking ({p.reference}); nothing is duplicated. Your room is held for 30 minutes from each attempt, if it is still free.</p>
            </>
          )}
        </>
      )}
      {p.onBack && <button type="button" className="linklike" onClick={p.onBack}>{p.backLabel ?? '← Back'}</button>}
    </div>
  );
}
