/** Prompt-Abschnitt: Platzieren und Möblieren nach Bauplan. Keine unmaskierten Backticks, Grenzen nur aus Konstanten. */
export function promptLayoutSection(): string {
  return `# Möblieren (place, layout)
Räume des Bauplans mit Türen richtet layout ein (je Raum anderer \`seed\`), Einzelnes stellt place an Punkt oder Wand. Danach von oben ansehen (look, cut_above).`;
}
