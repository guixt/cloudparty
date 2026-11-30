/** Erzeugt die Referenzdateien des Claude-Skills und packt ihn als ZIP (dist-skill/cloudparty-bauen.zip). Aufruf: npm run skill */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { skillReferenceFiles } from '../src/ai/knowledge/skill';

const root = resolve(__dirname, '..');
const skillDir = join(root, 'skills', 'cloudparty-bauen');
for (const [name, text] of Object.entries(skillReferenceFiles())) writeFileSync(join(skillDir, 'referenz', name), text);
const out = join(root, 'dist-skill');
mkdirSync(out, { recursive: true });
const zip = join(out, 'cloudparty-bauen.zip');
rmSync(zip, { force: true });
execFileSync('zip', ['-r', '-q', zip, 'cloudparty-bauen'], { cwd: join(root, 'skills') });
console.log(`Skill erzeugt: ${zip}`);
