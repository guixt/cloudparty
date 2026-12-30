/** Prompt-Abschnitt: Skripte, die selbst die KI fragen. Keine unmaskierten Backticks. */
import { SCRIPT_AI_LIMITS as L } from '../../../shared/scriptAi';

export function promptScriptAiSection(): string {
  return `# Skripte, die selbst die KI fragen
Für Figuren, Führer, Lehrer, Bordcomputer und Objekte, die frei antworten oder Sprache verstehen: world.askAi in set_script (nicht im Logik-Graph). Feste Sätze und Schalter brauchen keine KI.
\`\`\`
let verlauf = [];
function onChat(text, avatar) {
  if (!/^museum/i.test(text)) return;
  world.askAi({ role: 'Du bist ein freundlicher Museumsführer. Höchstens zwei Sätze.', context: 'Vor dir steht ein Segelschiff von 1880.', question: text, history: verlauf, avatarId: avatar.id,
    actions: [{ name: 'licht_an', description: 'Beleuchtet das Schiff, wenn jemand mehr sehen will' }] });
}
function onAi(result) {
  if (!result.ok) { self.say(result.reason === 'busy' ? 'Einen Moment bitte.' : 'Ich bin gerade nicht ansprechbar.'); return; }
  verlauf = verlauf.concat([{ question: result.question, answer: result.text }]).slice(-4);
  self.say(result.text);
  if (result.action === 'licht_an') world.send('Scheinwerfer', 'an');
}
\`\`\`
- Jede Frage kostet Geld: nur auf Anrede, Klick oder Nähe, nie auf jede Chatzeile oder in onTick. Je Skript eine Frage zugleich, ${L.cooldownMs / 1000} s Abstand, ${L.timeoutMs / 1000} s Zeitlimit.
- avatarId immer aus dem Ereignis (avatar.id), nur der Browser dieser Person fragt. Bei !result.ok ein fester Satz.
- Diese KI redet nur. Was passieren soll, steht in actions und wird in onAi ausgeführt; Spielregeln (Schlüssel gefunden? Punkte?) prüft das Skript. Keine echten Geheimnisse in Rolle und Lage.
- Kurze Antworten mit self.say (sieht nur, wer fragt), lange oder für alle auf eine Text-Tafel mit self.setText. Frage bis ${L.question}, Rolle und Lage je bis ${L.role}, Antwort bis ${L.answer} Zeichen.
- Teste kostenlos mit script_test und ai_answers (mit Aktion und mit error). Sage am Ende, dass die KI im Spielmodus für diese Welt einmal erlaubt werden muss.`;
}
