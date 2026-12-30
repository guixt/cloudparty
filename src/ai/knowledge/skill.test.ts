import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_TOOLS } from '../../../shared/aiTools';
import { skillReferenceFiles } from './skill';

const dir = join(__dirname, '../../../skills/cloudparty-bauen');

describe('Claude-Skill cloudparty-bauen', () => {
  it('SKILL.md hat gültiges Frontmatter (name, description)', () => {
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    const m = /^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---\n/.exec(text);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/^[a-z0-9-]{1,64}$/);
    expect(m![2].length).toBeLessThanOrEqual(1024);
  });
  it('erzeugte Referenzen sind aktuell (sonst: npm run skill)', () => {
    for (const [name, text] of Object.entries(skillReferenceFiles())) {
      expect(readFileSync(join(dir, 'referenz', name), 'utf8'), `referenz/${name} veraltet – npm run skill ausführen`).toBe(text);
    }
  });
  it('in SKILL.md genannte Werkzeuge gibt es wirklich', () => {
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    const names = new Set(AI_TOOLS.map((t) => t.name));
    const mentioned = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]).filter((n) => !['radius_z', 'top_radius', 'tube_radius', 'degree_v', 'knots_u', 'knots_v', 'name_contains', 'cp_freeform', 'knot_mode', 'cut_above'].includes(n));
    for (const n of mentioned) expect(names.has(n as never), n).toBe(true);
  });
});
