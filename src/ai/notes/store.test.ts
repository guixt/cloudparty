// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_STORAGE_KEYS } from '../../../shared/aiTools/limits';
import { NOTE_LIMITS, NOTES_EXTENSION_KEY } from '../../../shared/notes';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { addNote, exportNotes, feedbackNote, importNotes, listNotes, markUsed, noteIndex, removeNote, searchNotes, updateNote, type NotesCtx } from './store';

let ctx: NotesCtx;
beforeEach(() => {
  localStorage.clear();
  const bus = new EventBus();
  ctx = { bus, store: createWorldStore(bus) };
});

describe('Notizen-Speicher', () => {
  it('speichert global in localStorage und pro Welt in extensions', () => {
    addNote(ctx, { title: 'Globaler Tipp', tip: 'a' });
    addNote(ctx, { title: 'Welt Tipp', tip: 'b', scope: 'world' });
    expect(localStorage.getItem(AI_STORAGE_KEYS.notesGlobal)).toContain('Globaler Tipp');
    expect(JSON.stringify(ctx.store.getState().world.extensions?.[NOTES_EXTENSION_KEY])).toContain('Welt Tipp');
    expect(listNotes(ctx, { scope: 'global', includePlaybook: false })).toHaveLength(1);
    expect(listNotes(ctx, { scope: 'world', includePlaybook: false })).toHaveLength(1);
  });

  it('bereinigt Steuerzeichen und kürzt', () => {
    const { note } = addNote(ctx, { title: 'Ti\u0000tel\n x', tip: 'y'.repeat(1000), tags: ['A', 'a', 'b\u0007', 't1', 't2', 't3', 't4', 't5'] });
    expect(note.title).toBe('Ti tel x');
    expect(note.tip).toHaveLength(NOTE_LIMITS.tip);
    expect(note.tags).toHaveLength(NOTE_LIMITS.tags);
    expect(note.tags[0]).toBe('a');
    expect(() => addNote(ctx, { title: ' ', tip: 'x' })).toThrow();
  });

  it('führt ähnliche Einträge zusammen', () => {
    addNote(ctx, { title: 'Dach bauen', tip: 'alt', tags: ['dach'] });
    const r = addNote(ctx, { title: 'dach  BAUEN', tip: 'neu', tags: ['haus'] });
    expect(r.merged).toBe(true);
    expect(r.note.tip).toBe('neu');
    expect(r.note.tags).toEqual(['dach', 'haus']);
    expect(listNotes(ctx, { includePlaybook: false })).toHaveLength(1);
    expect(addNote(ctx, { title: 'Wasser färben', tip: 'x' }).merged).toBe(false);
  });

  it('veraltet nach 3 x nicht geholfen, außer es half einmal', () => {
    const a = addNote(ctx, { title: 'Alpha', tip: 'x' }).note;
    for (let i = 0; i < 3; i++) feedbackNote(ctx, a.id, false);
    expect(listNotes(ctx, { includePlaybook: false })).toHaveLength(0);
    expect(listNotes(ctx, { includePlaybook: false, includeStale: true })[0]?.status).toBe('veraltet');
    const b = addNote(ctx, { title: 'Beta', tip: 'x' }).note;
    feedbackNote(ctx, b.id, true);
    for (let i = 0; i < 5; i++) feedbackNote(ctx, b.id, false);
    expect(listNotes(ctx, { includePlaybook: false }).map((n) => n.title)).toEqual(['Beta']);
    expect(feedbackNote(ctx, 'nix', true)).toBeUndefined();
  });

  it('ordnet Suche nach Treffern, Pin und Hilfreichkeit', () => {
    addNote(ctx, { title: 'Lampen setzen', tip: 'Licht an Wand', tags: ['licht'] });
    const b = addNote(ctx, { title: 'Brücke', tip: 'Licht am Ende', tags: ['bau'] }).note;
    feedbackNote(ctx, b.id, true);
    addNote(ctx, { title: 'Unrelated', tip: 'nichts', pinned: true });
    const r = searchNotes(ctx, 'Licht Lampen');
    expect(r[0]?.note.title).toBe('Lampen setzen');
    expect(r.map((x) => x.note.title)).not.toContain('Unrelated');
    expect(searchNotes(ctx, '', { tags: ['bau'] })[0]?.note.title).toBe('Brücke');
  });

  it('begrenzt die Anzahl und wirft schwache Einträge zuerst hinaus', () => {
    const keep = addNote(ctx, { title: 'Wichtig', tip: 'x', scope: 'world', pinned: true }).note;
    const words = ['apfel', 'birne', 'citrus', 'dattel', 'eisen', 'fenster', 'garten', 'hafen'];
    for (let i = 0; i < NOTE_LIMITS.worldMax + 5; i++) addNote(ctx, { title: `${words[i % 8]} ${words[(i * 3 + 1) % 8]}${i} ${i * 7}`, tip: 'x', scope: 'world' });
    const all = listNotes(ctx, { scope: 'world' });
    expect(all).toHaveLength(NOTE_LIMITS.worldMax);
    expect(all.some((n) => n.id === keep.id)).toBe(true);
  });

  it('update, remove, markUsed, Ereignis', () => {
    const spy = vi.fn();
    ctx.bus.on('notes.changed', spy);
    const n = addNote(ctx, { title: 'Eins', tip: 'x' }).note;
    expect(updateNote(ctx, n.id, { tip: 'y', pinned: true }).pinned).toBe(true);
    markUsed(ctx, [n.id]);
    expect(listNotes(ctx)[0]?.uses).toBe(1);
    expect(() => updateNote(ctx, 'nix', {})).toThrow();
    expect(removeNote(ctx, n.id)).toBe(true);
    expect(removeNote(ctx, n.id)).toBe(false);
    expect(spy).toHaveBeenCalledWith({ scope: 'global' });
    expect(noteIndex(ctx, { includePlaybook: false })).toEqual([]);
  });

  it('Export und Import', () => {
    addNote(ctx, { title: 'Eins', tip: 'x', tags: ['t'] });
    const w = addNote(ctx, { title: 'Zwei', tip: 'y', scope: 'world' }).note;
    feedbackNote(ctx, w.id, true);
    const json = exportNotes(ctx);
    localStorage.clear();
    const bus = new EventBus();
    const ctx2 = { bus, store: createWorldStore(bus) };
    expect(importNotes(ctx2, json)).toEqual({ added: 2, skipped: 0 });
    expect(listNotes(ctx2, { scope: 'world', includePlaybook: false })[0]?.helpful).toBe(1);
    expect(importNotes(ctx2, 'kaputt').skipped).toBe(1);
    expect(importNotes(ctx2, '{"notes":[{"title":1},{"title":"a","tip":"b"}]}')).toEqual({ added: 1, skipped: 1 });
  });

  it('übersteht defekten Speicher', () => {
    localStorage.setItem(AI_STORAGE_KEYS.notesGlobal, '{kaputt');
    expect(listNotes(ctx, { includePlaybook: false })).toEqual([]);
    expect(addNote(ctx, { title: 'a', tip: 'b' }).merged).toBe(false);
  });
});
