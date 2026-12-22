// Pasting a participant list (from Excel or typed), one dancer per line: number, name, crew.
const HEADER = /^(no|no\.|num|number|#|bib|name|names|dancer|dancers|dancer name|participant|participants|crew|crew name|team|city|country|crew \/ city)$/i;

export function parseRoster(text, existingNumbers = []) {
  let next = existingNumbers.reduce((m, n) => Math.max(m, Number(n) || 0), 0);
  const rows = [];
  let first = true;
  for (const line of String(text).split(/\r?\n/)) {
    const bits = line.split(/[,\t]/).map((x) => x.trim());
    if (!bits.join('')) continue;
    // A title row such as "No, Name, Crew" is not a dancer. A single word must be exactly "name(s)",
    // so a dancer who goes by "Crew" is still accepted.
    const filled = bits.filter(Boolean);
    const isHeader = first && (filled.length > 1 ? filled.every((b) => HEADER.test(b)) : /^names?$/i.test(filled[0]));
    first = false;
    if (isHeader) continue;
    let [number, name, crew] = bits;
    if (bits.length > 1 && number === '') number = ++next; // empty number column
    else if (bits.length === 1 || Number.isNaN(Number(number))) { crew = name; name = number; number = ++next; }
    else { number = Number(number); next = Math.max(next, number); }
    if (!name) continue;
    rows.push({ number, name, crew: crew || '' });
  }
  return rows;
}

// Numbers used by more than one dancer: [{ number, names }]
export function duplicateNumbers(parts) {
  const by = new Map();
  for (const p of parts) by.set(Number(p.number), [...(by.get(Number(p.number)) || []), p.name]);
  return [...by].filter(([, names]) => names.length > 1).map(([number, names]) => ({ number, names }));
}
