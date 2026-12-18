import 'server-only';
import { jsPDF } from 'jspdf';
import type { BookingRow } from '@/lib/bookings';

/**
 * Room bookings & payments as a landscape A4 PDF, in the same Abigael & Brenton theme as the RSVP guest list
 * (champagne, mocha, burgundy, gold). jsPDF, built-in fonts only.
 */
type RGB = [number, number, number];
const PAPER: RGB = [252, 248, 241];
const CHAMP: RGB = [239, 225, 202];
const CHAMP_D: RGB = [218, 196, 160];
const BURG: RGB = [92, 26, 39];
const MOCHA: RGB = [143, 107, 86];
const GOLD: RGB = [201, 166, 91];
const GOLD_L: RGB = [226, 200, 140];
const INK: RGB = [66, 44, 36];
const MUTE: RGB = [138, 112, 98];
const LINE: RGB = [228, 214, 194];
const ZEBRA: RGB = [248, 241, 230];

const PW = 297, PH = 210, M = 10, TW = PW - 2 * M;

export type BookingsReportOptions = { rsvps: Record<string, { reference: string; name: string }>; filterLabel: string };

const STATUS_LABEL: Record<string, string> = { paid: 'Confirmed', pending: 'Awaiting payment', review: 'Under review', failed: 'Payment failed', cancelled: 'Cancelled' };
const fmtDay = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function buildBookingsReport(all: BookingRow[], opts: BookingsReportOptions): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  // Confirmed bookings first, then the rest, newest first within each group.
  const rank = (b: BookingRow) => (b.status === 'paid' ? 0 : b.status === 'review' ? 1 : b.status === 'pending' ? 2 : 3);
  const rows = [...all].sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at));
  const paid = rows.filter((b) => b.status === 'paid');
  const revenue = paid.reduce((n, b) => n + b.total, 0);
  const roomNights = paid.reduce((n, b) => n + b.nights * b.rooms, 0);

  /* ---------- decoration ---------- */
  const page = () => { fill(PAPER); doc.rect(0, 0, PW, PH, 'F'); };
  const leaf = (x: number, y: number, ang: number, len: number, w: number, c: RGB) => {
    const rot = (px: number, py: number): [number, number] => [x + px * Math.cos(ang) - py * Math.sin(ang), y + px * Math.sin(ang) + py * Math.cos(ang)];
    const p0 = rot(0, 0), c1 = rot(len * 0.25, -w), c2 = rot(len * 0.75, -w), p1 = rot(len, 0), c3 = rot(len * 0.75, w), c4 = rot(len * 0.25, w);
    fill(c);
    doc.lines([[c1[0] - p0[0], c1[1] - p0[1], c2[0] - p0[0], c2[1] - p0[1], p1[0] - p0[0], p1[1] - p0[1]],
      [c3[0] - p1[0], c3[1] - p1[1], c4[0] - p1[0], c4[1] - p1[1], p0[0] - p1[0], p0[1] - p1[1]]], p0[0], p0[1], [1, 1], 'F', true);
  };
  const sprig = (dir: 1 | -1, y0: number, scale = 1) => {
    const x0 = dir === 1 ? 0 : PW;
    const pt = (t: number): [number, number] => [x0 + dir * (t * 44 * scale), y0 - Math.sin(t * 1.7) * 28 * scale];
    stroke(MOCHA); doc.setLineWidth(0.5);
    let prev = pt(0);
    for (let i = 1; i <= 16; i++) { const q = pt(i / 16); doc.line(prev[0], prev[1], q[0], q[1]); prev = q; }
    for (let i = 1; i <= 7; i++) {
      const t = i / 7.4;
      const [px, py] = pt(t), [qx, qy] = pt(t + 0.02);
      const tang = Math.atan2(qy - py, qx - px);
      const l = (14 - i * 1) * scale;
      leaf(px, py, tang - 0.85, l, 2.8 * scale, i % 2 ? GOLD : MOCHA);
      leaf(px, py, tang + 0.85, l, 2.8 * scale, i % 2 ? MOCHA : GOLD_L);
    }
    const [ex, ey] = pt(1);
    leaf(ex, ey, Math.atan2(ey - pt(0.95)[1], ex - pt(0.95)[0]), 12 * scale, 2.6 * scale, GOLD);
  };
  const rings = (cx: number, y: number) => {
    stroke(GOLD); doc.setLineWidth(0.7);
    doc.circle(cx - 2.8, y, 4.4); doc.circle(cx + 2.8, y, 4.4);
    fill(BURG); doc.circle(cx, y - 6.6, 1, 'F');
  };
  const heart = (cx: number, y: number, s = 1) => {
    fill(BURG);
    doc.circle(cx - 0.9 * s, y, 0.95 * s, 'F'); doc.circle(cx + 0.9 * s, y, 0.95 * s, 'F');
    doc.triangle(cx - 1.8 * s, y + 0.4 * s, cx + 1.8 * s, y + 0.4 * s, cx, y + 2.6 * s, 'F');
  };
  const pill = (cx: number, y: number, label: string) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    const total = doc.getTextWidth(label) + (label.length - 1) * 0.55;
    fill(CHAMP); doc.roundedRect(cx - total / 2 - 7, y - 5, total + 14, 8, 4, 4, 'F');
    ink(BURG); doc.text(label, cx - total / 2, y, { charSpace: 0.55 });
  };
  const heading = (title: string, sub: string, pillText: string, note: string) => {
    page();
    sprig(1, 40); sprig(-1, 40);
    rings(PW / 2, 14);
    ink(BURG); doc.setFont('times', 'italic'); doc.setFontSize(34); doc.text(title, PW / 2, 34, { align: 'center' });
    ink(MOCHA); doc.setFont('times', 'bold'); doc.setFontSize(15); doc.text(sub, PW / 2, 44, { align: 'center', charSpace: 1.6 });
    pill(PW / 2, 54, pillText);
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(note, PW / 2, 63, { align: 'center' });
  };

  /* ---------- table helpers ---------- */
  type Col = { label: string; w: number; align?: 'left' | 'center' };
  const PAD = 2.6, LH = 4.1, MIN_ROW = 10;
  let y = 0;
  const tableHead = (cols: Col[]) => {
    fill(CHAMP); stroke(CHAMP_D); doc.setLineWidth(0.3);
    doc.roundedRect(M, y, TW, 10, 1.5, 1.5, 'FD');
    ink(BURG); doc.setFont('times', 'bold'); doc.setFontSize(10.5);
    let x = M;
    cols.forEach((c, i) => {
      if (i > 0) { stroke(CHAMP_D); doc.line(x, y, x, y + 10); }
      if (c.align === 'left') doc.text(c.label, x + PAD, y + 6.5); else doc.text(c.label, x + c.w / 2, y + 6.5, { align: 'center' });
      x += c.w;
    });
    y += 10;
  };
  // Built-in PDF fonts cannot draw emoji or non-Latin letters (they come out as garbage), so drop them.
  const clean = (t: string) => t.normalize('NFC').replace(/[^\u0020-\u007E\u00A0-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u2022\n]/g, '').replace(/[ \t]{2,}/g, ' ').trim();
  const wrap = (raw: string, w: number, size: number, bold = false): string[] => {
    const s = clean(raw || '');
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
    return s ? (doc.splitTextToSize(s, w - 2 * PAD) as string[]) : [];
  };
  const rowFrame = (cols: Col[], h: number, odd: boolean) => {
    if (odd) { fill(ZEBRA); doc.rect(M, y, TW, h, 'F'); }
    stroke(LINE); doc.setLineWidth(0.25);
    doc.line(M, y + h, M + TW, y + h);
    let x = M;
    cols.forEach((c, i) => { if (i > 0) doc.line(x, y, x, y + h); x += c.w; });
    doc.line(M, y, M, y + h); doc.line(M + TW, y, M + TW, y + h);
  };
  const box = (x: number, yy: number, on: boolean, s = 4.4) => {
    stroke(BURG); doc.setLineWidth(0.35); fill([255, 255, 255]);
    doc.roundedRect(x, yy, s, s, 0.8, 0.8, 'FD');
    if (on) { doc.setLineWidth(0.8); doc.line(x + s * 0.2, yy + s * 0.55, x + s * 0.42, yy + s * 0.78); doc.line(x + s * 0.42, yy + s * 0.78, x + s * 0.82, yy + s * 0.22); }
  };
  const put = (lines: string[], x: number, o: { bold?: boolean; color?: RGB; size?: number } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size ?? 9); ink(o.color ?? INK);
    lines.forEach((l, i) => doc.text(l, x + PAD, y + 6.4 + i * LH));
  };
  const newPage = (cols: Col[], cont: string) => {
    doc.addPage(); page();
    ink(BURG); doc.setFont('times', 'italic'); doc.setFontSize(13); doc.text(cont, M, 15);
    stroke(GOLD); doc.setLineWidth(0.5); doc.line(M, 18.5, PW - M, 18.5);
    y = 24; tableHead(cols);
  };

  /* ================= Bookings ================= */
  heading('Abigael & Brenton', 'ROOM BOOKINGS & PAYMENTS', 'FRIDAY 15 JANUARY 2027  ·  SULTAN PALACE, KIKAMBALA, COAST',
    `${opts.filterLabel}  ·  ${rows.length} bookings  ·  ${paid.length} confirmed  ·  KES ${revenue.toLocaleString('en-KE')} received  ·  ${roomNights} room-nights  ·  Generated ${new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium' })}`);
  y = 69;
  const cols: Col[] = [
    { label: 'No.', w: 10 }, { label: 'Guest', w: 38, align: 'left' }, { label: 'Contact', w: 44, align: 'left' }, { label: 'Room', w: 32, align: 'left' },
    { label: 'Dates', w: 28, align: 'left' }, { label: 'Guests', w: 13 }, { label: 'RSVP', w: 26, align: 'left' }, { label: 'Total (KES)', w: 22 },
    { label: 'Status', w: 28, align: 'left' }, { label: 'Staying / notes', w: 36, align: 'left' },
  ];
  tableHead(cols);
  rows.forEach((b, i) => {
    const rsvp = b.response_id ? opts.rsvps[b.response_id] : null;
    const noRoom = b.status === 'review' && (b.payment_note ?? '').startsWith('Paid — no room');
    const statusText = noRoom ? 'Paid: no room' : STATUS_LABEL[b.status] ?? b.status;
    const lines = {
      guest: [...wrap(b.full_name, cols[1].w, 9.5, true), ...wrap(b.reference, cols[1].w, 7.6)],
      contact: [...wrap(b.email, cols[2].w, 8.6), ...wrap(b.phone, cols[2].w, 8.6)],
      room: wrap(`${b.room_name} x${b.rooms}`, cols[3].w, 9),
      dates: [...wrap(`${fmtDay(b.check_in)} to ${fmtDay(b.check_out)}`, cols[4].w, 9), ...wrap(`${b.nights} night${b.nights === 1 ? '' : 's'}`, cols[4].w, 8)],
      rsvp: rsvp ? [...wrap(rsvp.name, cols[6].w, 8.6), ...wrap(rsvp.reference, cols[6].w, 7.6)] : wrap('Booked on /stay', cols[6].w, 8.2),
      status: [...wrap(statusText, cols[8].w, 9, true), ...wrap(b.payhero_receipt ? `M-Pesa ${b.payhero_receipt}` : '', cols[8].w, 7.8)],
      notes: wrap([b.notes, b.status !== 'paid' ? b.payment_note : ''].filter(Boolean).join(' · '), cols[9].w, 8),
    };
    const h = Math.max(MIN_ROW, Math.max(...Object.values(lines).map((l) => l.length)) * LH + 4.2);
    if (y + h > PH - 14) newPage(cols, 'Abigael & Brenton  ·  Room Bookings & Payments (continued)');
    rowFrame(cols, h, i % 2 === 1);
    let x = M;
    put([String(i + 1)], x, { color: MUTE }); x += cols[0].w;
    put(lines.guest, x, { bold: false }); x += cols[1].w;
    put(lines.contact, x, { size: 8.6 }); x += cols[2].w;
    put(lines.room, x); x += cols[3].w;
    put(lines.dates, x); x += cols[4].w;
    put([String(b.guests)], x + cols[5].w / 2 - 1.2, { }); x += cols[5].w;
    put(lines.rsvp, x, { color: rsvp ? INK : MUTE, size: 8.6 }); x += cols[6].w;
    put([b.total.toLocaleString('en-KE')], x, { bold: b.status === 'paid' }); x += cols[7].w;
    put(lines.status, x, { bold: b.status === 'paid', color: b.status === 'paid' ? BURG : noRoom || b.status === 'review' ? MOCHA : MUTE }); x += cols[8].w;
    put(lines.notes, x, { color: MUTE, size: 8 });
    y += h;
  });
  if (rows.length === 0) { ink(MUTE); doc.setFont('helvetica', 'italic'); doc.setFontSize(10); doc.text('No bookings to show.', PW / 2, y + 10, { align: 'center' }); }

  /* ---------- footer on every page ---------- */
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    stroke(GOLD); doc.setLineWidth(0.4); doc.line(M, PH - 9, PW - M, PH - 9);
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6);
    doc.text('Abigael & Brenton  ·  Friday 15 January 2027  ·  Sultan Palace, Kikambala, Coast  ·  Private: for the wedding team only', M, PH - 4.8);
    doc.text(`Page ${i} of ${pages}`, PW - M, PH - 4.8, { align: 'right' });
  }
  return Buffer.from(doc.output('arraybuffer'));
}
