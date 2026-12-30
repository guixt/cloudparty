/**
 * Erzeugt die automatisch abgeleiteten Referenzdateien des Claude-Skills „cloudparty-bauen“ (skills/cloudparty-bauen/referenz/),
 * damit Skill, App-Prompt, Werkzeugliste und Playbook aus einer Quelle stammen. Aufruf: npm run skill.
 */
import { AI_TOOLS } from '../../../shared/aiTools';
import { DEFAULT_ISLAND } from '../../../shared/types';
import { buildSystemPrompt } from '../core/prompt';
import { PROGRAM_BASICS, PROGRAM_EXAMPLE, docsText } from '../../program/docs';
import playbookRaw from './playbook.md?raw';

const HEAD = (title: string) => `<!-- Automatisch erzeugt mit \`npm run skill\` – nicht von Hand ändern. -->\n# ${title}\n\n`;

export function skillReferenceFiles(): Record<string, string> {
  const prompt = buildSystemPrompt({ world: { island: DEFAULT_ISLAND } } as never, {});
  const regeln =
    HEAD('Bau-Regeln der Cloudparty-KI') +
    'Dies ist der Systemprompt, mit dem die eingebaute KI der App arbeitet (Stand: Standardgrenzen). Über MCP gelten dieselben Werkzeuge und Regeln; Grenzen können in der App anders eingestellt sein, und Rückfragen stellst du im Chat.\n\n---\n\n' +
    prompt +
    '\n';
  const werkzeuge =
    HEAD('Werkzeuge') +
    AI_TOOLS.map((t) => `## ${t.name}${t.mutates ? ' (ändert die Welt)' : ''}\n${t.description}\n`).join('\n');
  const playbook = HEAD('Playbook (mitgelieferte Tipps)') + playbookRaw.replace(/^# .*\n/, '');
  const programm = HEAD('Bauprogramme: alle Funktionen') + `${PROGRAM_BASICS}\n\n${docsText()}\n\n## Beispiel\n\n\`\`\`js\n${PROGRAM_EXAMPLE}\n\`\`\`\n`;
  return { 'regeln.md': regeln, 'werkzeuge.md': werkzeuge, 'playbook.md': playbook, 'bauprogramm.md': programm };
}
