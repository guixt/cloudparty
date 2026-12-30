/** Mitgelieferte, nur lesbare Tipps (Playbook): werden aus `playbook.md` gelesen (Vite `?raw`). */
import type { Note, NoteKind } from '../../../shared/notes';
import { NOTE_KINDS } from '../../../shared/notes';
import playbookRaw from './playbook.md?raw';

/** Fester Zeitstempel, damit die Tipps stabil und unveränderlich sind. */
const PLAYBOOK_TIME = 1;

/** Stabile id aus dem Titel (unabhängig von der Reihenfolge in der Datei). */
function slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Zerlegt den Markdown-Text des Playbooks in Notizen (Kopfzeilen `## Titel`, `tags:`, `kind:`, dann Text). */
export function parsePlaybook(raw: string): Note[] {
  const notes: Note[] = [];
  const blocks = raw.split(/^## /m).slice(1);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const title = (lines.shift() ?? '').trim();
    let tags: string[] = [];
    let kind: NoteKind = 'tip';
    const body: string[] = [];
    for (const line of lines) {
      const t = /^tags:\s*(.*)$/i.exec(line);
      const k = /^kind:\s*(\S+)\s*$/i.exec(line);
      if (t && body.length === 0) {
        tags = t[1].split(',').map((s) => s.trim()).filter(Boolean);
      } else if (k && body.length === 0) {
        if ((NOTE_KINDS as readonly string[]).includes(k[1])) kind = k[1] as NoteKind;
      } else if (line.startsWith('#')) {
        continue;
      } else {
        body.push(line);
      }
    }
    const tip = body.join(' ').replace(/\s+/g, ' ').trim();
    if (!title || !tip) continue;
    notes.push({
      id: `pb_${slug(title)}`,
      title,
      tip,
      tags,
      kind,
      scope: 'global',
      source: 'playbook',
      status: 'bestaetigt',
      helpful: 0,
      unhelpful: 0,
      uses: 0,
      created: PLAYBOOK_TIME,
      updated: PLAYBOOK_TIME,
    });
  }
  return notes;
}

export const PLAYBOOK_NOTES: Note[] = parsePlaybook(playbookRaw);
