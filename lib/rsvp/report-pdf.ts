import 'server-only';
import { jsPDF } from 'jspdf';
import type { ResponseRecord } from '@/lib/rsvp/store';

/**
 * Branded A4 guest-list report for the wedding team: summary, attending guests grouped by invitation (with a tick box
 * for check-in), accommodation requests and declines. Built server-side with jsPDF, built-in fonts only.
 */
const BURG: [number, number, number] = [92, 26, 39];
const GOLD: [number, number, number] = [201, 166, 91];
const INK: [number, number, number] = [60, 40, 32];
const MUTE: [number, number, number] = [130, 108, 96];
const PAPER: [number, number, number] = [251, 246, 238];
const LINE: [number, number, number] = [226, 212, 196];

const PW = 210, PH = 297, M = 14;
const kes = (n: number) => 'KES ' + Math.round(n).toLocaleString('en-US');
export function buildGuestReport(all: ResponseRecord[]): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const attending = all.filter((r) => r.attending).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const declined = all.filter((r) => !r.attending).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const people = attending.flatMap((r) => r.guests);
  const adults = people.filter((p) => p.category === 'adult').length;
  const children = people.length - adults;
  const checkedIn = people.filter((p) => p.checkedInAt).length;
  const stays = all.filter((r) => r.attending && r.stay && r.stay.status !== 'cancelled' && r.stay.status !== 'declined');

  let y = 0;
  const fill = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: [number, number, number]) => doc.setDrawColor(c[0], c[1], c[2]);
  const clip = (s: string, w: number) => {
    let t = s;
    while (t.length > 1 && doc.getTextWidth(t) > w) t = t.slice(0, -1);
    return t === s ? s : t.trimEnd() + '…';
  };

  /* ---------- cover header ---------- */
  fill(BURG); doc.rect(0, 0, PW, 40, 'F');
  fill(GOLD); doc.rect(0, 40, PW, 1.2, 'F');
  ink([255, 243, 226]);
  doc.setFont('times', 'italic'); doc.setFontSize(27); doc.text('Abigael & Brenton', M, 21);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  doc.text('GUEST LIST & RSVP REPORT', M, 29, { charSpace: 1.2 });
  ink(GOLD); doc.setFontSize(8.5);
  doc.text('Friday 15 January 2027  ·  Sultan Palace, Kikambala, Coast', M, 35);
  ink([255, 243, 226]); doc.setFontSize(8);
  doc.text('Generated ' + new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }), PW - M, 29, { align: 'right' });

  /* ---------- summary cards ---------- */
  y = 50;
  const cards: [string, string, string][] = [
    [String(attending.length), 'Invitations in', `${declined.length} declined`],
    [String(people.length), 'Guests attending', `${adults} adults · ${children} children`],
    [String(checkedIn), 'Checked in', `${Math.max(people.length - checkedIn, 0)} still expected`],
    [String(stays.length), 'Stay requests', `${stays.filter((s) => s.stay!.status === 'confirmed').length} confirmed`],
  ];
  const cw = (PW - 2 * M - 3 * 4) / 4;
  cards.forEach(([big, label, sub], i) => {
    const x = M + i * (cw + 4);
    fill(PAPER); stroke(LINE); doc.setLineWidth(0.25); doc.roundedRect(x, y, cw, 24, 2, 2, 'FD');
    fill(GOLD); doc.rect(x, y + 3, 0.9, 18, 'F');
    ink(BURG); doc.setFont('times', 'bold'); doc.setFontSize(22); doc.text(big, x + 5, y + 12);
    ink(INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.text(label.toUpperCase(), x + 5, y + 17.5, { charSpace: 0.3 });
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(sub, x + 5, y + 21.5);
  });
  y += 24 + 8;

  const dietary = people.filter((p) => p.dietary && p.dietary.trim());
  if (dietary.length) {
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    const line = `Dietary notes: ${dietary.length} guest${dietary.length === 1 ? '' : 's'} (shown in the table below).`;
    doc.text(line, M, y); y += 6;
  }

  /* ---------- paging helpers ---------- */
  const room = (h: number) => {
    if (y + h > PH - 18) { doc.addPage(); y = 18; return true; }
    return false;
  };
  const section = (title: string, count: string) => {
    room(20);
    ink(BURG); doc.setFont('times', 'bold'); doc.setFontSize(14); doc.text(title, M, y + 4);
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(count, PW - M, y + 4, { align: 'right' });
    fill(GOLD); doc.rect(M, y + 6.5, 18, 0.8, 'F');
    y += 11;
  };
  type Col = { label: string; x: number; w: number };
  const head = (cols: Col[]) => {
    fill(BURG); doc.rect(M, y, PW - 2 * M, 7, 'F');
    ink([255, 243, 226]); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
    cols.forEach((c) => doc.text(c.label.toUpperCase(), c.x, y + 4.7, { charSpace: 0.4 }));
    y += 7;
  };
  const cell = (c: Col, s: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(8.3);
    doc.text(clip(s, c.w - 1.5), c.x, y + 4.6);
  };

  /* ---------- attending guests ---------- */
  section('Attending guests', `${attending.length} invitations · ${people.length} guests`);
  const gc: Col[] = [
    { label: '', x: M + 2, w: 6 }, { label: 'Guest', x: M + 10, w: 56 }, { label: 'Type', x: M + 68, w: 14 },
    { label: 'Invitation', x: M + 84, w: 26 }, { label: 'Phone', x: M + 112, w: 30 }, { label: 'Dietary / stay', x: M + 144, w: 38 },
  ];
  head(gc);
  let g = 0;
  for (const r of attending) {
    const rowH = 6.4;
    r.guests.forEach((p, i) => {
      if (room(rowH + (i === 0 ? 0 : 0))) head(gc);
      if (g % 2 === 0) { fill([253, 250, 245]); doc.rect(M, y, PW - 2 * M, rowH, 'F'); }
      if (i === 0) { stroke(LINE); doc.setLineWidth(0.3); doc.line(M, y, PW - M, y); }
      // check-in tick box
      stroke(MUTE); doc.setLineWidth(0.25); doc.rect(M + 2, y + 1.6, 3.2, 3.2);
      if (p.checkedInAt) { stroke(BURG); doc.setLineWidth(0.5); doc.line(M + 2.6, y + 3.2, M + 3.4, y + 4.2); doc.line(M + 3.4, y + 4.2, M + 4.8, y + 2.1); }
      ink(INK); cell(gc[1], p.fullName, p.isPrimary);
      ink(MUTE); cell(gc[2], p.category === 'child' ? 'Child' : 'Adult');
      if (i === 0) {
        ink(BURG); cell(gc[3], r.reference, true);
        ink(INK); cell(gc[4], r.whatsapp);
      }
      const note = [p.dietary, i === 0 && r.stay ? `${r.stay.roomName} x${r.stay.units}` : ''].filter(Boolean).join(' · ');
      ink(MUTE); cell(gc[5], note);
      y += rowH;
    });
    g++;
  }
  if (attending.length === 0) { ink(MUTE); doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.text('No attending RSVPs yet.', M, y + 5); y += 9; }
  stroke(LINE); doc.setLineWidth(0.3); doc.line(M, y, PW - M, y);
  y += 10;

  /* ---------- accommodation ---------- */
  if (stays.length) {
    section('Accommodation requests', `${stays.length} request${stays.length === 1 ? '' : 's'}`);
    const sc: Col[] = [
      { label: 'Guest', x: M + 2, w: 44 }, { label: 'Room', x: M + 48, w: 40 }, { label: 'Units', x: M + 90, w: 12 },
      { label: 'Dates', x: M + 104, w: 34 }, { label: 'Estimate', x: M + 140, w: 22 }, { label: 'Status', x: M + 164, w: 20 },
    ];
    head(sc);
    stays.forEach((r, i) => {
      if (room(6.4)) head(sc);
      if (i % 2 === 0) { fill([253, 250, 245]); doc.rect(M, y, PW - 2 * M, 6.4, 'F'); }
      const s = r.stay!;
      ink(INK); cell(sc[0], r.fullName, true); cell(sc[1], s.roomName); cell(sc[2], String(s.units));
      cell(sc[3], `${s.checkIn} to ${s.checkOut}`); cell(sc[4], kes(s.estimatedAmount));
      ink(s.status === 'confirmed' ? BURG : MUTE); cell(sc[5], s.status[0].toUpperCase() + s.status.slice(1), true);
      y += 6.4;
    });
    stroke(LINE); doc.line(M, y, PW - M, y);
    y += 10;
  }

  /* ---------- declined ---------- */
  if (declined.length) {
    section('Declined', `${declined.length} invitation${declined.length === 1 ? '' : 's'}`);
    const dc: Col[] = [{ label: 'Name', x: M + 2, w: 50 }, { label: 'Invitation', x: M + 54, w: 26 }, { label: 'Message', x: M + 82, w: 100 }];
    head(dc);
    declined.forEach((r, i) => {
      if (room(6.4)) head(dc);
      if (i % 2 === 0) { fill([253, 250, 245]); doc.rect(M, y, PW - 2 * M, 6.4, 'F'); }
      ink(INK); cell(dc[0], r.fullName, true); ink(BURG); cell(dc[1], r.reference, true); ink(MUTE); cell(dc[2], r.message ?? '');
      y += 6.4;
    });
    stroke(LINE); doc.line(M, y, PW - M, y);
  }

  /* ---------- footer on every page ---------- */
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    stroke(GOLD); doc.setLineWidth(0.4); doc.line(M, PH - 12, PW - M, PH - 12);
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    doc.text('Abigael & Brenton  ·  15 January 2027  ·  Private: for the wedding team only', M, PH - 7.5);
    doc.text(`Page ${i} of ${pages}`, PW - M, PH - 7.5, { align: 'right' });
  }
  return Buffer.from(doc.output('arraybuffer'));
}
