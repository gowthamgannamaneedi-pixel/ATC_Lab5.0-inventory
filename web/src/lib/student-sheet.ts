import { strFromU8, unzipSync } from 'fflate';

/**
 * Reads a college Excel list in the browser and keeps only the NIAT ID, name and year.
 * Phone numbers, parents' names and everything else in the sheet never leave the device.
 */
export interface SheetResult { file: File; found: number; withoutId: string[]; unnamed: string[] }

const clean = (s: string) => s.replace(/[\u200b\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const key = (s: string) => clean(s).toLowerCase().replace(/[\s-]+/g, '_');
const ID = ['niat_id', 'niatid', 'student_id'];
const NAME = ['student_name', 'name', 'full_name'];

/** N25… joined in 2025. A BTech year starts in July, so that is 2nd year from July 2026. */
export function yearFromId(id: string, now = new Date()): number | null {
  const joined = /^N(\d\d)/.exec(id)?.[1];
  if (!joined) return null;
  const year = now.getFullYear() - (now.getMonth() < 6 ? 1 : 0) - (2000 + Number(joined)) + 1;
  return year >= 1 && year <= 4 ? year : null;
}

function sheets(bytes: Uint8Array): string[][][] {
  const files = unzipSync(bytes, { filter: (f) => /^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/.test(f.name) && f.originalSize < 50_000_000 });
  const xml = (name: string) => new DOMParser().parseFromString(strFromU8(files[name]!), 'application/xml');
  const all = (el: Document | Element, tag: string) => [...el.getElementsByTagNameNS('*', tag)];
  // Phonetic hints sit beside the real text and are not part of it.
  const text = (el: Element) => all(el, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent).join('');
  const shared = files['xl/sharedStrings.xml'] ? all(xml('xl/sharedStrings.xml'), 'si').map(text) : [];
  return Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).map((name) =>
    all(xml(name), 'row').map((row) => {
      const cells: string[] = [];
      for (const c of all(row, 'c')) {
        const letters = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0];
        const at = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const v = all(c, 'v')[0]?.textContent ?? '';
        const type = c.getAttribute('t');
        cells[at] = clean(type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? text(c) : v);
      }
      return cells;
    }));
}

export async function readStudentSheet(file: File): Promise<SheetResult> {
  let pages: string[][][];
  try {
    pages = sheets(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error('That Excel file could not be read. Save it again as .xlsx and retry.');
  }
  const students = new Map<string, { name: string; year: string }>();
  const ids = new Set<string>();
  const withoutId = new Set<string>();
  for (const rows of pages) {
    const top = rows.findIndex((r, i) => i < 10 && r.some((c) => c && [...ID, 'student_name'].includes(key(c))));
    if (top < 0) continue;
    const head = Array.from(rows[top]!, (c) => key(c ?? ''));
    const [idAt, nameAt, yearAt] = [head.findIndex((h) => ID.includes(h)), head.findIndex((h) => NAME.includes(h)), head.indexOf('year')];
    for (const r of rows.slice(top + 1)) {
      const id = (r[idAt] ?? '').toUpperCase();
      const name = (r[nameAt] ?? '').replace(/[,\s]+$/, '');
      if (id) ids.add(id);
      if (id && name) students.set(id, { name, year: r[yearAt] || String(yearFromId(id) ?? '') });
      else if (name) withoutId.add(name);
    }
  }
  if (!students.size) throw new Error('No students found. The sheet needs a NIAT ID column and a student name column.');
  const cell = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const csv = ['niat_id,name,year', ...[...students].sort(([a], [b]) => a.localeCompare(b)).map(([id, s]) => [id, s.name, s.year].map(cell).join(','))].join('\r\n');
  return { file: new File([csv], 'students.csv', { type: 'text/csv' }), found: students.size, withoutId: [...withoutId], unnamed: [...ids].filter((id) => !students.has(id)) };
}
