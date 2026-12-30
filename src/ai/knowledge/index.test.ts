import { describe, expect, it } from 'vitest';
import { NOTE_LIMITS } from '../../../shared/notes';
import { PLAYBOOK_NOTES, parsePlaybook } from './index';

describe('Playbook', () => {
  it('enthält 20 bis 30 Tipps mit festen Eigenschaften', () => {
    expect(PLAYBOOK_NOTES.length).toBeGreaterThanOrEqual(20);
    expect(PLAYBOOK_NOTES.length).toBeLessThanOrEqual(30);
    for (const n of PLAYBOOK_NOTES) {
      expect(n.source).toBe('playbook');
      expect(n.scope).toBe('global');
      expect(n.status).toBe('bestaetigt');
    }
  });
  it('hält die Längengrenzen ein', () => {
    for (const n of PLAYBOOK_NOTES) {
      expect(n.title.length, n.title).toBeLessThanOrEqual(NOTE_LIMITS.title);
      expect(n.tip.length, n.title).toBeLessThanOrEqual(NOTE_LIMITS.tip);
      expect(n.tags.length, n.title).toBeGreaterThan(0);
      expect(n.tags.length, n.title).toBeLessThanOrEqual(NOTE_LIMITS.tags);
      for (const t of n.tags) expect(t.length, t).toBeLessThanOrEqual(NOTE_LIMITS.tagLength);
    }
  });
  it('hat eindeutige ids und Titel und gültige Arten', () => {
    expect(new Set(PLAYBOOK_NOTES.map((n) => n.id)).size).toBe(PLAYBOOK_NOTES.length);
    expect(new Set(PLAYBOOK_NOTES.map((n) => n.title)).size).toBe(PLAYBOOK_NOTES.length);
    expect(PLAYBOOK_NOTES.some((n) => n.kind === 'rezept')).toBe(true);
    expect(PLAYBOOK_NOTES.some((n) => n.kind === 'fehler')).toBe(true);
  });
  it('parst das Format', () => {
    const [n] = parsePlaybook('# Kopf\n\n## Titel\ntags: a, b\nkind: fehler\nText eins\nText zwei\n');
    expect(n).toMatchObject({ title: 'Titel', tags: ['a', 'b'], kind: 'fehler', tip: 'Text eins Text zwei' });
  });
});
