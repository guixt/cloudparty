import { describe, expect, it } from 'vitest';
import type { EntitySpec } from '../../shared/types';
import { EventBus } from '../core/events';
import { createWorldStore } from '../core/store';
import { History, HISTORY_LIMIT } from './history';

const box = (id: string, x = 0): EntitySpec => ({
  id,
  ref: 'EntitySpec.box',
  transform: { pos: [x, 0.5, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] },
});

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().loadWorld({ ...store.getState().toWorldSpec(), entities: [] });
  let t = 1000;
  const history = new History(store, bus, () => t);
  history.attach();
  const events: string[] = [];
  bus.on('entity.added', (e) => events.push(`add:${e.source}`));
  bus.on('entity.changed', (e) => events.push(`chg:${e.source}`));
  bus.on('entity.removed', (e) => events.push(`rem:${e.source}`));
  return { bus, store, history, events, advance: (ms: number) => (t += ms) };
}

describe('History', () => {
  it('macht add/remove rückgängig und stellt sie wieder her', () => {
    const { store, history } = setup();
    store.getState().addEntity(box('a'));
    expect(history.undoCount).toBe(1);
    history.undo();
    expect(store.getState().entities.a).toBeUndefined();
    history.redo();
    expect(store.getState().entities.a).toBeDefined();
    store.getState().removeEntity('a');
    history.undo();
    expect(store.getState().entities.a).toBeDefined();
    history.redo();
    expect(store.getState().entities.a).toBeUndefined();
  });

  it('stellt Felder inklusive entfernter Felder wieder her', () => {
    const { store, history, advance } = setup();
    store.getState().addEntity(box('a'));
    advance(5000);
    store.getState().updateEntity('a', { physics: { mode: 'static' } });
    advance(5000);
    store.getState().updateEntity('a', { name: 'X' });
    history.undo();
    expect(store.getState().entities.a.name).toBeUndefined();
    history.undo();
    expect(store.getState().entities.a.physics).toBeUndefined();
    history.redo();
    expect(store.getState().entities.a.physics?.mode).toBe('static');
  });

  it('fasst schnelle Änderungen desselben Feldes zusammen', () => {
    const { store, history, advance } = setup();
    store.getState().addEntity(box('a'));
    advance(5000);
    for (const n of ['A', 'AB', 'ABC']) {
      store.getState().updateEntity('a', { name: n });
      advance(100);
    }
    expect(history.undoCount).toBe(2);
    history.undo();
    expect(store.getState().entities.a.name).toBeUndefined();
    advance(5000);
    store.getState().updateEntity('a', { name: 'Q' });
    advance(100);
    store.getState().updateEntity('a', { material: { color: '#ff0000' } });
    expect(history.undoCount).toBe(3);
  });

  it('zeichnet transiente und fremde Änderungen nicht auf, Undo wird gesendet aber nicht aufgezeichnet', () => {
    const { store, history, events } = setup();
    store.getState().addEntity(box('a'));
    store.getState().updateEntity('a', { name: 'T' }, { transient: true });
    store.getState().updateEntity('a', { name: 'R' }, { source: 'remote' });
    store.getState().addEntity(box('b'), { source: 'script' });
    expect(history.undoCount).toBe(1);
    events.length = 0;
    history.undo();
    expect(events).toEqual(['rem:local']);
    expect(history.undoCount).toBe(0);
    expect(history.redoCount).toBe(1);
  });

  it('Neue Änderung leert den Redo-Stapel', () => {
    const { store, history } = setup();
    store.getState().addEntity(box('a'));
    history.undo();
    expect(history.state.getState().canRedo).toBe(true);
    store.getState().addEntity(box('b'));
    expect(history.state.getState().canRedo).toBe(false);
  });

  it('Gizmo-Geste: Rückgängig stellt den Stand vor dem Ziehen wieder her', () => {
    const { store, history } = setup();
    store.getState().addEntity(box('a', 1));
    history.pin('a');
    for (const x of [2, 3, 4]) {
      store.getState().updateEntity('a', { transform: { ...box('a').transform, pos: [x, 0.5, 0] } }, { transient: true });
    }
    store.getState().updateEntity('a', { transform: { ...box('a').transform, pos: [4, 0.5, 0] } });
    expect(history.undoCount).toBe(2);
    history.undo();
    expect(store.getState().entities.a.transform.pos).toEqual([1, 0.5, 0]);
  });

  it('begrenzt auf 200 Schritte und leert bei world.loaded', () => {
    const { store, history, bus, advance } = setup();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      advance(5000);
      store.getState().addEntity(box(`e${i}`));
    }
    expect(history.undoCount).toBe(HISTORY_LIMIT);
    store.getState().loadWorld({ ...store.getState().toWorldSpec(), entities: [] });
    bus.emit('world.loaded', { world: store.getState().toWorldSpec() });
    expect(history.undoCount).toBe(0);
    expect(history.state.getState().canUndo).toBe(false);
  });
  it('fasst gruppierte Änderungen zu einem Undo-Schritt zusammen', () => {
    const { store, history, bus } = setup();
    store.getState().addEntity(box('x'));
    bus.emit('history.group.begin', {});
    store.getState().addEntity(box('a'));
    store.getState().addEntity(box('b'));
    store.getState().updateEntity('x', { name: 'neu' });
    store.getState().removeEntity('a');
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(2);
    history.undo();
    expect(Object.keys(store.getState().entities)).toEqual(['x']);
    expect(store.getState().entities.x.name).toBeUndefined();
    history.redo();
    expect(Object.keys(store.getState().entities).sort()).toEqual(['b', 'x']);
    expect(store.getState().entities.x.name).toBe('neu');
  });

  it('leere und verschachtelte Gruppen erzeugen keinen oder nur einen Schritt', () => {
    const { store, history, bus } = setup();
    bus.emit('history.group.begin', {});
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(0);
    bus.emit('history.group.begin', {});
    bus.emit('history.group.begin', {});
    store.getState().addEntity(box('a'));
    store.getState().addEntity(box('b'));
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(0);
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(1);
  });

  it('Mehrfach-Geste (Gruppe) ist genau ein Undo-Schritt', () => {
    const { store, bus, history } = setup();
    for (const id of ['a', 'b', 'c']) store.getState().addEntity(box(id));
    history.clear();
    for (const id of ['a', 'b', 'c']) history.pin(id);
    bus.emit('history.group.begin', {});
    for (const id of ['a', 'b', 'c']) {
      const e = store.getState().entities[id];
      store.getState().updateEntity(id, { transform: { ...e.transform, pos: [5, 0.5, 5] } }, { source: 'local' });
    }
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(1);
    history.undo();
    for (const id of ['a', 'b', 'c']) expect(store.getState().entities[id].transform.pos).toEqual([0, 0.5, 0]);
    history.redo();
    expect(store.getState().entities.b.transform.pos).toEqual([5, 0.5, 5]);
  });
});

describe('Urheber-Stempel und Undo', () => {
  it('der Stempel allein ist kein Undo-Schritt, Undo und Redo stellen den Urheber mit her', () => {
    const { store, history, bus } = setup();
    const by = (id: string) => store.getState().entities[id]?.meta?.by;
    store.getState().addEntity(box('a'));
    expect([by('a'), history.undoCount]).toEqual(['nutzer', 1]);
    // KI-Werkzeug: ändern, danach stempeln, beides in einer Gruppe
    bus.emit('history.group.begin', {});
    store.getState().updateEntity('a', { name: 'KI' });
    store.getState().addEntity(box('b'));
    for (const id of ['a', 'b']) store.getState().updateEntity(id, { meta: { by: 'ki-app', at: 5 } });
    bus.emit('history.group.end', {});
    expect(history.undoCount).toBe(2);
    history.undo();
    expect([by('a'), store.getState().entities.b]).toEqual(['nutzer', undefined]);
    history.redo();
    expect([by('a'), by('b')]).toEqual(['ki-app', 'ki-app']);
    store.getState().updateEntity('a', { meta: { by: 'x' } });
    expect(history.undoCount).toBe(2);
  });

  it('Undo entfernt den Stempel, wenn es vorher keinen gab', () => {
    const { store, history } = setup();
    store.getState().loadWorld({ ...store.getState().toWorldSpec(), entities: [box('a')] });
    store.getState().updateEntity('a', { name: 'X' });
    history.undo();
    expect(store.getState().entities.a).toEqual(box('a'));
  });
});
