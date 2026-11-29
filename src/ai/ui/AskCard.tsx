/** Rückfrage-Karte der KI (ask_user): Optionen als Knöpfe, Freitext und Haken „als Tipp merken“. */
import { useState } from 'react';
import type { AskAnswer } from '../api';
import type { Message } from './state';

export type AskMessage = Extract<Message, { kind: 'ask' }>;

export function AskCard({ m, onAnswer }: { m: AskMessage; onAnswer: (answer: AskAnswer | null) => void }) {
  const [text, setText] = useState('');
  const [remember, setRemember] = useState(false);
  const pending = m.status === 'pending';
  const allowText = m.allowText !== false;
  const submitText = () => {
    const t = text.trim();
    if (t) onAnswer({ text: t, remember });
  };
  return (
    <div className="ai-confirm ai-ask" data-testid="ai-ask">
      <div className="ai-confirm-q">{m.question}</div>
      {pending ? (
        <>
          {m.options && m.options.length > 0 && (
            <div className="cp-row" style={{ flexWrap: 'wrap' }}>
              {m.options.map((o, i) => (
                <button key={i} type="button" className="cp-button" data-testid="ai-ask-option" onClick={() => onAnswer({ text: o, option: i, remember })}>
                  {o}
                </button>
              ))}
            </div>
          )}
          {allowText && (
            <div className="cp-row">
              <input
                type="text"
                className="cp-input"
                data-testid="ai-ask-text"
                value={text}
                placeholder="Eigene Antwort …"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitText();
                }}
              />
              <button type="button" className="cp-button cp-button-primary" data-testid="ai-ask-send" disabled={text.trim() === ''} onClick={submitText}>
                Antworten
              </button>
            </div>
          )}
          <div className="cp-row">
            {m.offerNote !== false && (
              <label className="cp-muted">
                <input type="checkbox" data-testid="ai-ask-remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> als Tipp merken
              </label>
            )}
            <button type="button" className="cp-button" data-testid="ai-ask-cancel" onClick={() => onAnswer(null)}>
              Abbrechen
            </button>
          </div>
        </>
      ) : (
        <div className="cp-muted" data-testid="ai-ask-done">
          {m.status === 'answered' && m.answer ? `Antwort: ${m.answer.text}${m.answer.remember ? ' (als Tipp gemerkt)' : ''}` : 'Keine Antwort'}
        </div>
      )}
    </div>
  );
}
