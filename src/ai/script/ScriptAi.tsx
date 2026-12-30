/** Oberfläche der Skript-KI: Rückfrage je Welt, Zähler oben rechts und Einstellungen. */
import { useState } from 'react';
import { useStore } from 'zustand';
import { AI_MODELS } from '../../../shared/aiTools';
import { SCRIPT_AI_LIMITS } from '../../../shared/scriptAi';
import { getScriptModel, hasApiKey, setScriptModel } from '../core/settings';
import { scriptAi, type ScriptAiConsent } from './service';

const CHOICES: [Exclude<ScriptAiConsent, 'ask'>, string][] = [
  ['on', 'Erlaubt – Fragen gehen an Anthropic und kosten Guthaben deines Schlüssels'],
  ['test', 'Nur Testantworten – kostenlos, zum Ausprobieren'],
  ['off', 'Aus'],
];

export function ScriptAiSettings() {
  const s = useStore(scriptAi.store, (v) => v);
  const [, force] = useState(0);
  const range = SCRIPT_AI_LIMITS.perSession;
  return (
    <div data-testid="script-ai-settings">
      <div className="cp-label">KI in Skripten (nur in dieser Welt)</div>
      {CHOICES.map(([id, label]) => (
        <label key={id} className="ai-radio">
          <input type="radio" name="script-ai-consent" data-testid={`script-ai-${id}`} checked={s.consent === id || (id === 'off' && s.consent === 'ask')} onChange={() => scriptAi.setConsent(id)} />
          <span>{label}</span>
        </label>
      ))}
      <label className="cp-label" htmlFor="script-ai-model">
        Modell für Skripte (alle Welten)
      </label>
      <select id="script-ai-model" className="cp-select" data-testid="script-ai-model" value={getScriptModel()} onChange={(e) => { setScriptModel(e.target.value); force((n) => n + 1); }}>
        {AI_MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <label className="cp-label" htmlFor="script-ai-limit">
        Höchstens so viele Anfragen je Sitzung ({range.min} bis {range.max})
      </label>
      <input id="script-ai-limit" key={s.limit} className="cp-input" type="number" data-testid="script-ai-limit" min={range.min} max={range.max} defaultValue={s.limit} onBlur={(e) => scriptAi.setLimit(Number(e.target.value))} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <div className="cp-row">
        <span className="cp-muted" data-testid="script-ai-used">
          Bisher {s.used} von {s.limit} Anfragen, {s.tokens.toLocaleString('de-DE')} Tokens
        </span>
        <button type="button" className="cp-button" data-testid="script-ai-reset" onClick={() => scriptAi.resetUsed()}>
          Zähler zurücksetzen
        </button>
      </div>
    </div>
  );
}

/** Rückfrage, sobald in einer Welt ein Skript läuft, das die KI nutzt. */
export function ScriptAiConsentCard() {
  const s = useStore(scriptAi.store, (v) => v);
  if (s.users === 0 || s.consent !== 'ask' || s.testing) return null;
  return (
    <div className="cp-panel ai-script-card" role="dialog" aria-label="KI in dieser Welt" data-testid="script-ai-card">
      <strong>Diese Welt möchte die KI nutzen</strong>
      <p>
        {s.users === 1 ? 'Ein Objekt kann' : `${s.users} Objekte können`} mit dir sprechen. Deine Fragen und Angaben aus der Welt gehen dann an Anthropic, bezahlt mit deinem API-Schlüssel (höchstens {s.limit} Anfragen je Sitzung). Den Schlüssel selbst sieht kein Skript. Erlaube es nur, wenn du der Welt vertraust.
      </p>
      {!hasApiKey() && <p className="cp-muted">Du hast noch keinen Schlüssel hinterlegt: Fenster „KI“, dann Einstellungen.</p>}
      <div className="cp-row">
        <button type="button" className="cp-button cp-button-primary" data-testid="script-ai-allow" onClick={() => scriptAi.setConsent('on')}>
          Erlauben
        </button>
        <button type="button" className="cp-button" data-testid="script-ai-mock" onClick={() => scriptAi.setConsent('test')}>
          Nur Testantworten
        </button>
        <button type="button" className="cp-button" data-testid="script-ai-deny" onClick={() => scriptAi.setConsent('off')}>
          Nein
        </button>
      </div>
    </div>
  );
}

const STATE = { ask: 'aus', off: 'aus', test: 'Test' } as const;
/** Zähler oben rechts, solange die Welt die KI nutzt; ein Klick öffnet die Einstellungen. */
export function ScriptAiBadge() {
  const s = useStore(scriptAi.store, (v) => v);
  const [open, setOpen] = useState(false);
  if (s.users === 0 || s.testing) return null;
  return (
    <>
      <button type="button" className={`cp-button ai-script-badge${open ? ' cp-button-active' : ''}`} data-testid="script-ai-badge" aria-expanded={open} title="KI-Anfragen der Skripte in dieser Sitzung" onClick={() => setOpen(!open)}>
        Skript-KI: {s.consent === 'on' ? `${s.used}/${s.limit}` : STATE[s.consent]}
        {s.pending > 0 ? ' …' : ''}
      </button>
      {open && (
        <div className="cp-panel ai-script-panel">
          <ScriptAiSettings />
        </div>
      )}
    </>
  );
}
