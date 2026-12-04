/**
 * Erzeugt die Referenzdateien des Claude-Skills und packt ihn zweifach (Aufruf: npm run skill):
 *  - dist-skill/cloudparty-bauen.zip          – reiner Skill-Ordner (Einstellungen › Skills)
 *  - dist-skill/cloudparty-bauen-plugin.zip   – Plugin mit .claude-plugin/plugin.json und skills/… (Deine Plugins)
 * Beide Pakete tragen einen Stand (Version, Datum, Commit) in plugin.json und in der SKILL.md-Kopie.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { skillReferenceFiles } from '../src/ai/knowledge/skill';

const root = resolve(__dirname, '..');
const skillDir = join(root, 'skills', 'cloudparty-bauen');
for (const [name, text] of Object.entries(skillReferenceFiles())) writeFileSync(join(skillDir, 'referenz', name), text);

const git = (...args: string[]): string => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const sha = git('rev-parse', '--short', 'HEAD') || 'unbekannt';
const count = git('rev-list', '--count', 'HEAD') || '0';
const dirty = git('status', '--porcelain') !== '';
const date = new Date().toISOString().slice(0, 10);
const version = `1.0.${count}`;
const stand = `${version} · ${date} · ${sha}${dirty ? ' (mit lokalen Änderungen)' : ''}`;

const out = join(root, 'dist-skill');
const stage = join(out, 'stage');
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

/** Kopie des Skill-Ordners mit Stand-Zeile direkt unter dem Frontmatter. */
function stageSkill(target: string): void {
  cpSync(skillDir, target, { recursive: true });
  const file = join(target, 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace(/^(---\n[\s\S]*?\n---\n)/, `$1\n_Stand: ${stand}_\n`));
}

// 1) Reiner Skill
const skillStage = join(stage, 'skill');
stageSkill(join(skillStage, 'cloudparty-bauen'));
execFileSync('zip', ['-r', '-q', join(out, 'cloudparty-bauen.zip'), 'cloudparty-bauen'], { cwd: skillStage });

// 2) Plugin
const pluginStage = join(stage, 'plugin');
stageSkill(join(pluginStage, 'skills', 'cloudparty-bauen'));
mkdirSync(join(pluginStage, '.claude-plugin'), { recursive: true });
const manifest = {
  name: 'cloudparty-bauen',
  version,
  description: `Bauen in Cloudparty über den Cloudparty-MCP-Server (Stand ${date}, Commit ${sha}).`,
  author: { name: 'Cloudparty' },
};
writeFileSync(join(pluginStage, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n');
execFileSync('zip', ['-r', '-q', join(out, 'cloudparty-bauen-plugin.zip'), '.claude-plugin', 'skills'], { cwd: pluginStage });

rmSync(stage, { recursive: true, force: true });
console.log(`Stand ${stand}`);
console.log(`Skill:  ${join(out, 'cloudparty-bauen.zip')}`);
console.log(`Plugin: ${join(out, 'cloudparty-bauen-plugin.zip')}`);
