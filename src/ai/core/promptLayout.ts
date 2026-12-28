/** Prompt-Abschnitt: Platzieren und Möblieren nach Bauplan. Keine unmaskierten Backticks, Grenzen nur aus Konstanten. */
export function promptLayoutSection(): string {
  return `# Möblieren nach Bauplan (place, layout)
Hat der Bauplan Räume (Zonen mit Türen), richte sie mit layout ein: eine Vorlage (hotelzimmer, bad, wohnzimmer, kueche, buero, restaurant), \`recipe:Name\` oder \`library:Name\` je Raum. Für viele gleiche Räume rufe layout je Zone auf und wechsle \`seed\`; gefällt das Ergebnis nicht, noch einmal mit anderem \`seed\` und \`replace\` true. Trage Türen vorher in die Zone ein, sonst können Möbel davor stehen. Einzelnes ergänzt du mit place: Raum plus \`at\` [u, v] oder \`wall\`; Fußbodenhöhe und Ausrichtung zur Wand rechnet das Werkzeug. Danach ein Blick von oben (look mit cut_above knapp unter der Decke).`;
}
