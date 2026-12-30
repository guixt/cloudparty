import { expect, it } from 'vitest';
import { entitySummary } from './summary';

it('zeigt der KI keine hochgeladenen Dateien im Zustand', () => {
  const text = JSON.stringify(entitySummary({ id: 's', ref: 'EntitySpec.sound', transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: { url: `data:audio/mpeg;base64,${'A'.repeat(5000)}`, volume: 0.5 } }));
  expect(text.length).toBeLessThan(600);
  expect(text).toContain('"volume":0.5');
});
