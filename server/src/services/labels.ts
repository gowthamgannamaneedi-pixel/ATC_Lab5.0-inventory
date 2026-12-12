import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { env } from '../env.js';

export const packetUrl = (token: string) => `${env.APP_URL}/p/${token}`;

const asset = (name: string) => join(import.meta.dirname, '../../assets', name);
export const LOGO = asset('logo.png');
const MARK = asset('mark.png');

const mm = (n: number) => (n * 72) / 25.4;
const PAGE = { cols: 3, rows: 7, w: mm(63.5), h: mm(38.1), left: mm(7.2), top: mm(15.1), gapX: mm(2.5) };

interface Label { code: string; qrToken: string; component: string; quantity: string; box: string | null }

/** A4 sheet of 21 labels, 63.5 × 38.1 mm (Avery L7160 layout). */
export async function labelsPdf(labels: Label[]): Promise<PDFKit.PDFDocument> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: '5.0 Lab packet labels' } });
  const perPage = PAGE.cols * PAGE.rows;
  for (const [i, l] of labels.entries()) {
    if (i && i % perPage === 0) doc.addPage();
    const slot = i % perPage;
    const x = PAGE.left + (slot % PAGE.cols) * (PAGE.w + PAGE.gapX);
    const y = PAGE.top + Math.floor(slot / PAGE.cols) * PAGE.h;
    const qr = await QRCode.toBuffer(packetUrl(l.qrToken), { errorCorrectionLevel: 'M', margin: 2, width: 420 });
    const size = mm(31);
    doc.roundedRect(x + 2, y + 2, PAGE.w - 4, PAGE.h - 4, 4).lineWidth(0.4).strokeColor('#cccccc').stroke();
    doc.image(qr, x + mm(1.5), y + (PAGE.h - size) / 2, { width: size });
    const tx = x + mm(33);
    const width = PAGE.w - mm(35.5);
    doc.image(MARK, tx, y + mm(3.2), { width: mm(4.5) });
    doc.fillColor('#444').font('Helvetica').fontSize(6).text('5.0 Lab, NIAT x CDU', tx + mm(5.7), y + mm(4.6), { width: width - mm(5.7) });
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(9).text(l.component, tx, y + mm(8.5), { width, height: mm(11), ellipsis: true });
    doc.fontSize(l.code.length > 16 ? 6.5 : 8).text(l.code, tx, y + mm(21), { width });
    doc.font('Helvetica').fontSize(7).fillColor('#333').text(l.quantity, tx, y + mm(26.5), { width, height: mm(3.5), ellipsis: true });
    if (l.box) doc.text(`Box ${l.box}`, tx, y + mm(30), { width, height: mm(3.5), ellipsis: true });
  }
  doc.end();
  return doc;
}
