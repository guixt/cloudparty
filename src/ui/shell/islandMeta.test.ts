import { describe, expect, it } from 'vitest';
import { allTags, cleanMeta, filterIslands, parseTags, sortIslands, type IslandListEntry, type IslandMeta } from './islandMeta';

const list: IslandListEntry[] = [
  { id: 'a', name: 'Hotel 2', updatedAt: 3, source: 'local' },
  { id: 'b', name: 'Musikinsel', updatedAt: 1, source: 'local' },
  { id: 'c', name: 'Gewächshaus', updatedAt: 2, source: 'local' },
];
const meta: Record<string, IslandMeta> = {
  a: { tags: ['hotel', 'mcp'], notes: 'Wendeltreppe fehlt noch', favorite: true },
  c: { tags: ['garten'], thumb: 'data:image/jpeg;base64,xx' },
};

describe('Inselverwaltung: Filtern und Sortieren', () => {
  it('sucht in Name, Notizen und Schlagwörtern', () => {
    expect(filterIslands(list, meta, { query: 'treppe' }).map((e) => e.id)).toEqual(['a']);
    expect(filterIslands(list, meta, { query: 'MUSIK' }).map((e) => e.id)).toEqual(['b']);
    expect(filterIslands(list, meta, { query: 'garten' }).map((e) => e.id)).toEqual(['c']);
    expect(filterIslands(list, meta, { query: 'hotel mcp' }).map((e) => e.id)).toEqual(['a']);
  });
  it('filtert nach Schlagwort, Favorit, Notizen, Bild', () => {
    expect(filterIslands(list, meta, { tag: 'hotel' }).map((e) => e.id)).toEqual(['a']);
    expect(filterIslands(list, meta, { favoritesOnly: true }).map((e) => e.id)).toEqual(['a']);
    expect(filterIslands(list, meta, { withNotes: true }).map((e) => e.id)).toEqual(['a']);
    expect(filterIslands(list, meta, { withThumb: true }).map((e) => e.id)).toEqual(['c']);
  });
  it('sortiert nach Datum, Name und Favorit', () => {
    expect(sortIslands(list, meta, 'neu').map((e) => e.id)).toEqual(['a', 'c', 'b']);
    expect(sortIslands(list, meta, 'alt').map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(sortIslands(list, meta, 'name').map((e) => e.id)).toEqual(['c', 'a', 'b']);
    expect(sortIslands(list, {}, 'favorit').map((e) => e.id)).toEqual(['a', 'c', 'b']);
  });
  it('zählt Schlagwörter und bereinigt Eingaben', () => {
    expect(allTags(meta)).toEqual([{ tag: 'garten', count: 1 }, { tag: 'hotel', count: 1 }, { tag: 'mcp', count: 1 }]);
    expect(parseTags(' Hotel, test;rund ,')).toEqual(['Hotel', 'test', 'rund']);
    const m = cleanMeta({ tags: ['Hotel', 'hotel', ' '], notes: '  ', thumb: 'javascript:x', favorite: false });
    expect(m.tags).toEqual(['hotel']);
    expect(m.notes).toBeUndefined();
    expect(m.thumb).toBeUndefined();
    expect(m.favorite).toBeUndefined();
  });
});
