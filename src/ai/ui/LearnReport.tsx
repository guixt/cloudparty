/** Lernbericht: Wunschliste (erledigt markieren) und ein Knopf, der Protokoll, Erfahrungsbuch und Wunschliste als eine Datei exportiert. */
import { useState } from 'react';
import type { Wish } from '../../../shared/notes';
import { exportLog } from '../core/log';
import { exportNotes, type NotesCtx } from '../notes/store';
import { listWishes, removeWish, setWishStatus, wishesToText } from '../notes/wishes';

/** Baut den Bericht (Text) für die Auswertung durch den Entwickler. */
export function buildLearnReport(ctx?: NotesCtx): string {
  let book = '(kein Erfahrungsbuch verfügbar)';
  if (ctx) {
    try {
      book = exportNotes(ctx);
    } catch {
      book = '(Erfahrungsbuch nicht lesbar)';
    }
  }
  return ['# Cloudparty Lernbericht', `Erstellt: ${new Date().toISOString()}`, '', '## Wunschliste', wishesToText(), '', '## Erfahrungsbuch (JSON)', book, '', '## Protokoll (JSON-Zeilen)', exportLog()].join('\n');
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LearnReport({ ctx }: { ctx?: NotesCtx } = {}): JSX.Element {
  const [wishes, setWishes] = useState<Wish[]>(() => listWishes());
  const refresh = () => setWishes(listWishes());
  return (
    <div className="ai-learn" data-testid="learn-report">
      <h3>Wunschliste</h3>
      {wishes.length === 0 ? (
        <p className="cp-muted" data-testid="wish-empty">Noch keine Wünsche der KI.</p>
      ) : (
        <ul className="ai-wishes">
          {wishes.map((w) => (
            <li key={w.id} data-testid="wish-item" className={w.status === 'erledigt' ? 'cp-muted' : undefined}>
              <label>
                <input type="checkbox" data-testid="wish-done" checked={w.status === 'erledigt'} onChange={(e) => { setWishStatus(w.id, e.target.checked ? 'erledigt' : 'offen'); refresh(); }} />{' '}
                {w.text}
              </label>
              {w.reason ? <div className="cp-muted">Grund: {w.reason}</div> : null}
              {w.example ? <div className="cp-muted">Beispiel: {w.example}</div> : null}
              <button type="button" className="cp-button" data-testid="wish-remove" onClick={() => { removeWish(w.id); refresh(); }}>Löschen</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="cp-button" data-testid="learn-export" onClick={() => download('cloudparty-lernbericht.txt', buildLearnReport(ctx))}>
        Lernbericht exportieren
      </button>
    </div>
  );
}
