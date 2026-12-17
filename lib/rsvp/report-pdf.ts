import 'server-only';
import { jsPDF } from 'jspdf';
import type { ResponseRecord } from '@/lib/rsvp/store';

/**
 * "Wedding Guest List Tracker" + "RSVP Tracker" as a clean A4 PDF: sage-green tables with a tick box per guest,
 * leaf sprigs and a rings motif (jsPDF, built-in fonts only).
 */
type RGB = [number, number, number];
const PAPER: RGB = [251, 250, 246];
const SAGE: RGB = [223, 232, 220];
const SAGE_D: RGB = [196, 210, 194];
const DEEP: RGB = [38, 66, 52];
const LEAF1: RGB = [108, 142, 110];
const LEAF2: RGB = [138, 168, 135];
const INK: RGB = [52, 62, 56];
const MUTE: RGB = [120, 134, 124];
const LINE: RGB = [208, 218, 206];

const PW = 210, PH = 297, M = 10, TW = PW - 2 * M;

export function buildGuestReport(all: ResponseRecord[]): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  const clip = (s: string, w: number) => {
    let t = s || '';
    if (doc.getTextWidth(t) <= w) return t;
    while (t.length > 1 && doc.getTextWidth(t + '…') > w) t = t.slice(0, -1);
    return t.trimEnd() + '…';
  };

  const responses = [...all].sort((a, b) => a.fullName.localeCompare(b.fullName));
  const attending = responses.filter((r) => r.attending);
  const declined = responses.filter((r) => !r.attending);
  const attendingPeople = attending.reduce((n, r) => n + r.guests.length, 0);

  /* ---------- decoration ---------- */
  const page = () => { fill(PAPER); doc.rect(0, 0, PW, PH, 'F'); };
  /** A leaf from (x,y) pointing at `ang` radians, length `len`, half-width `w`. */
  const leaf = (x: number, y: number, ang: number, len: number, w: number, c: RGB) => {
    const rot = (px: number, py: number): [number, number] => [x + px * Math.cos(ang) - py * Math.sin(ang), y + px * Math.sin(ang) + py * Math.cos(ang)];
    const p0 = rot(0, 0), c1 = rot(len * 0.25, -w), c2 = rot(len * 0.75, -w), p1 = rot(len, 0), c3 = rot(len * 0.75, w), c4 = rot(len * 0.25, w);
    fill(c);
    doc.lines([[c1[0] - p0[0], c1[1] - p0[1], c2[0] - p0[0], c2[1] - p0[1], p1[0] - p0[0], p1[1] - p0[1]],
      [c3[0] - p1[0], c3[1] - p1[1], c4[0] - p1[0], c4[1] - p1[1], p0[0] - p1[0], p0[1] - p1[1]]], p0[0], p0[1], [1, 1], 'F', true);
  };
  /** A sprig entering from a page edge and curving up and inwards. dir = 1 (left edge) or -1 (right edge). */
  const sprig = (dir: 1 | -1, y0: number, scale = 1) => {
    const x0 = dir === 1 ? 0 : PW;
    const pt = (t: number): [number, number] => [x0 + dir * (t * 40 * scale), y0 - Math.sin(t * 1.7) * 26 * scale];
    stroke(LEAF1); doc.setLineWidth(0.5);
    let prev = pt(0);
    for (let i = 1; i <= 16; i++) { const q = pt(i / 16); doc.line(prev[0], prev[1], q[0], q[1]); prev = q; }
    for (let i = 1; i <= 7; i++) {
      const t = i / 7.4;
      const [px, py] = pt(t), [qx, qy] = pt(t + 0.02);
      const tang = Math.atan2(qy - py, qx - px);
      const l = (13 - i * 0.9) * scale;
      leaf(px, py, tang - 0.85, l, 2.6 * scale, i % 2 ? LEAF1 : LEAF2);
      leaf(px, py, tang + 0.85, l, 2.6 * scale, i % 2 ? LEAF2 : LEAF1);
    }
    const [ex, ey] = pt(1);
    leaf(ex, ey, Math.atan2(ey - pt(0.95)[1], ex - pt(0.95)[0]), 11 * scale, 2.4 * scale, LEAF1);
  };
  const rings = (cx: number, y: number) => {
    stroke(DEEP); doc.setLineWidth(0.5);
    doc.circle(cx - 2.6, y, 4.2); doc.circle(cx + 2.6, y, 4.2);
    fill(DEEP); doc.circle(cx, y - 6.2, 0.9, 'F');
  };
  const heart = (cx: number, y: number, s = 1) => {
    fill(DEEP);
    doc.circle(cx - 0.9 * s, y, 0.95 * s, 'F'); doc.circle(cx + 0.9 * s, y, 0.95 * s, 'F');
    doc.triangle(cx - 1.8 * s, y + 0.4 * s, cx + 1.8 * s, y + 0.4 * s, cx, y + 2.6 * s, 'F');
  };
  const pill = (cx: number, y: number, label: string) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6);
    const total = doc.getTextWidth(label) + (label.length - 1) * 0.5;
    fill(SAGE); doc.roundedRect(cx - total / 2 - 6, y - 4.6, total + 12, 7.4, 3.7, 3.7, 'F');
    ink(DEEP); doc.text(label, cx - total / 2, y, { charSpace: 0.5 });
  };

  /* ---------- table helpers ---------- */
  type Col = { label: string; w: number; align?: 'left' | 'center' };
  const ROW = 6.9;
  let y = 0;
  const tableHead = (cols: Col[]) => {
    fill(SAGE); stroke(SAGE_D); doc.setLineWidth(0.25);
    doc.roundedRect(M, y, TW, 8.2, 1.2, 1.2, 'FD');
    ink(INK); doc.setFont('times', 'bold'); doc.setFontSize(8.8);
    let x = M;
    cols.forEach((c, i) => {
      if (i > 0) { stroke(SAGE_D); doc.line(x, y, x, y + 8.2); }
      doc.text(c.label, c.align === 'center' || c.align === undefined ? x + c.w / 2 : x + 2, y + 5.4, { align: c.align === 'left' ? 'left' : 'center' });
      x += c.w;
    });
    y += 8.2;
  };
  const gridRow = (cols: Col[], odd: boolean) => {
    if (odd) { fill([246, 249, 244]); doc.rect(M, y, TW, ROW, 'F'); }
    stroke(LINE); doc.setLineWidth(0.2);
    doc.line(M, y + ROW, M + TW, y + ROW);
    let x = M;
    stroke(LINE);
    cols.forEach((c, i) => { if (i > 0) doc.line(x, y, x, y + ROW); x += c.w; });
    doc.line(M, y, M, y + ROW); doc.line(M + TW, y, M + TW, y + ROW);
  };
  const box = (x: number, yy: number, on: boolean) => {
    stroke(MUTE); doc.setLineWidth(0.25); fill([255, 255, 255]);
    doc.roundedRect(x, yy, 3.2, 3.2, 0.5, 0.5, 'FD');
    if (on) { stroke(DEEP); doc.setLineWidth(0.55); doc.line(x + 0.6, yy + 1.7, x + 1.4, yy + 2.6); doc.line(x + 1.4, yy + 2.6, x + 2.7, yy + 0.7); }
  };
  const text = (s: string, x: number, w: number, o: { bold?: boolean; color?: RGB; size?: number } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size ?? 8.2); ink(o.color ?? INK);
    doc.text(clip(s, w - 3), x + 2, y + 4.7);
  };
  const needPage = (cols: Col[], cont: string) => {
    if (y + ROW > PH - 16) {
      doc.addPage(); page();
      ink(DEEP); doc.setFont('times', 'italic'); doc.setFontSize(11); doc.text(cont, M, 14);
      stroke(SAGE_D); doc.setLineWidth(0.3); doc.line(M, 17, PW - M, 17);
      y = 22; tableHead(cols);
    }
  };

  /* ================= PAGE 1: Guest List Tracker ================= */
  page();
  sprig(1, 36); sprig(-1, 36);
  rings(PW / 2, 14);
  ink(DEEP); doc.setFont('times', 'bold'); doc.setFontSize(31); doc.text('Wedding', PW / 2, 33, { align: 'center' });
  doc.setFont('times', 'italic'); doc.setFontSize(27); doc.text('Guest List Tracker', PW / 2, 47, { align: 'center' });
  pill(PW / 2, 57, 'ABIGAEL & BRENTON  ·  15 JANUARY 2027');
  ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  doc.text(`${responses.length} invitations  ·  ${attendingPeople} guests attending  ·  ${declined.length} declined  ·  Generated ${new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium' })}`, PW / 2, 66, { align: 'center' });
  y = 71;

  const gcols: Col[] = [
    { label: 'No.', w: 9 }, { label: 'Guest Name', w: 36, align: 'left' }, { label: 'Relationship', w: 32, align: 'left' },
    { label: 'Address / Email', w: 36, align: 'left' }, { label: 'Phone', w: 26, align: 'left' }, { label: 'Invited', w: 14 },
    { label: 'Attending', w: 16 }, { label: 'Notes', w: 21, align: 'left' },
  ];
  tableHead(gcols);
  type Line = { name: string; rel: string; email: string; phone: string; attending: boolean; note: string };
  const lines: Line[] = [];
  for (const r of responses) {
    if (!r.attending || r.guests.length === 0) {
      lines.push({ name: r.fullName, rel: 'Main guest', email: r.email, phone: r.whatsapp, attending: false, note: r.attending ? '' : 'Declined' });
      continue;
    }
    const primary = r.guests.find((g) => g.isPrimary) ?? r.guests[0];
    for (const g of r.guests) {
      const main = g.id === primary.id;
      lines.push({
        name: g.fullName,
        rel: main ? 'Main guest' : `${g.category === 'child' ? 'Child' : 'Guest'} of ${primary.fullName.split(' ')[0]}`,
        email: main ? r.email : g.email ?? '',
        phone: main ? r.whatsapp : g.whatsapp ?? '',
        attending: true,
        note: [g.dietary && !/^(none|n\/a|no|nil|-)$/i.test(g.dietary.trim()) ? g.dietary : '', main && r.stay ? r.stay.roomName : ''].filter(Boolean).join(' · '),
      });
    }
  }
  lines.forEach((l, i) => {
    needPage(gcols, 'Wedding Guest List Tracker (continued)');
    gridRow(gcols, i % 2 === 1);
    let x = M;
    ink(MUTE); text(String(i + 1), x, gcols[0].w, { color: MUTE }); x += gcols[0].w;
    text(l.name, x, gcols[1].w, { bold: true }); x += gcols[1].w;
    text(l.rel, x, gcols[2].w, { color: MUTE }); x += gcols[2].w;
    text(l.email, x, gcols[3].w); x += gcols[3].w;
    text(l.phone, x, gcols[4].w); x += gcols[4].w;
    box(x + gcols[5].w / 2 - 1.6, y + 1.8, true); x += gcols[5].w;
    box(x + gcols[6].w / 2 - 1.6, y + 1.8, l.attending); x += gcols[6].w;
    text(l.note, x, gcols[7].w, { color: MUTE, size: 7.4 });
    y += ROW;
  });
  if (lines.length === 0) { ink(MUTE); doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.text('No RSVPs yet.', PW / 2, y + 8, { align: 'center' }); y += 12; }

  /* ================= RSVP Tracker ================= */
  doc.addPage(); page();
  sprig(1, 30, 0.8); sprig(-1, 30, 0.8);
  stroke(SAGE_D); doc.setLineWidth(0.3); doc.line(M + 22, 14, PW / 2 - 6, 14); doc.line(PW / 2 + 6, 14, PW - M - 22, 14);
  heart(PW / 2, 13, 1.1);
  ink(DEEP); doc.setFont('times', 'bold'); doc.setFontSize(27); doc.text('RSVP Tracker', PW / 2, 34, { align: 'center' });
  pill(PW / 2, 44, 'RECORD YOUR GUEST RESPONSES');
  y = 54;
  const rcols: Col[] = [
    { label: 'No.', w: 9 }, { label: 'Guest Name', w: 42, align: 'left' }, { label: 'RSVP Status', w: 66 },
    { label: 'Guest Count', w: 19 }, { label: 'Meal Choice', w: 26, align: 'left' }, { label: 'Notes', w: 28, align: 'left' },
  ];
  tableHead(rcols);
  responses.forEach((r, i) => {
    needPage(rcols, 'RSVP Tracker (continued)');
    gridRow(rcols, i % 2 === 1);
    let x = M;
    text(String(i + 1), x, rcols[0].w, { color: MUTE }); x += rcols[0].w;
    text(r.fullName, x, rcols[1].w, { bold: true }); x += rcols[1].w;
    const opts: [string, boolean][] = [['Attending', r.attending], ['Not Attending', !r.attending], ['No Response', false]];
    opts.forEach(([label, on], k) => {
      const ox = x + 2 + k * 22;
      box(ox, y + 1.8, on);
      doc.setFont('helvetica', on ? 'bold' : 'normal'); doc.setFontSize(6.6); ink(on ? DEEP : MUTE);
      doc.text(label, ox + 4.2, y + 4.3);
    });
    x += rcols[2].w;
    text(r.attending ? String(r.guests.length || r.adults + r.children) : '—', x, rcols[3].w, { color: INK }); x += rcols[3].w;
    const meal = r.attending ? [...new Set([r.dietary, ...r.guests.map((g) => g.dietary)].filter((d): d is string => !!d && !!d.trim()))].join(', ') : '';
    text(meal || '—', x, rcols[4].w, { color: MUTE, size: 7.4 }); x += rcols[4].w;
    text(r.message || (r.stay ? `Stay: ${r.stay.roomName}` : ''), x, rcols[5].w, { color: MUTE, size: 7.2 });
    y += ROW;
  });

  /* ---------- footer ---------- */
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    stroke(SAGE_D); doc.setLineWidth(0.3); doc.line(M, PH - 11, PW - M, PH - 11);
    ink(MUTE); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.2);
    doc.text('Abigael & Brenton  ·  Sultan Palace, Kikambala, Coast  ·  Private: for the wedding team only', M, PH - 6.5);
    doc.text(`Page ${i} of ${pages}`, PW - M, PH - 6.5, { align: 'right' });
  }
  return Buffer.from(doc.output('arraybuffer'));
}
