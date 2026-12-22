// Pasting a participant list (from Excel or typed), one dancer per line: number, name, crew, country.
// Crew and country are optional and may come in either order.
import { findCountry } from './countries.js';

const HEADER = /^(no|no\.|num|number|#|bib|name|names|dancer|dancers|dancer name|participant|participants|crew|crew name|team|city|state|country|country name|nationality|(crew|state|city) ?\/ ?(crew|state|city|country))$/i;
const COUNTRY_TITLE = /^(country|country name|nationality)$/i;
const NAME_TITLE = /^(name|names|dancer|dancers|dancer name|participant|participants)$/i;

// Returns [{ number, name, crew, country?, unknownCountry? }]
export function parseRoster(text, existingNumbers = []) {
  let next = existingNumbers.reduce((m, n) => Math.max(m, Number(n) || 0), 0);
  const rows = [];
  let first = true;
  let countryCol = -1; // position after the name, when a title row says which column is the country
  for (const line of String(text).split(/\r?\n/)) {
    const bits = line.split(/[,\t]/).map((x) => x.trim());
    if (!bits.join('')) continue;
    // A title row such as "No, Name, Crew" is not a dancer. A single word must be exactly "name(s)",
    // so a dancer who goes by "Crew" is still accepted.
    const filled = bits.filter(Boolean);
    const isHeader = first && (filled.length > 1 ? filled.every((b) => HEADER.test(b)) : /^names?$/i.test(filled[0]));
    first = false;
    if (isHeader) {
      const c = bits.findIndex((b) => COUNTRY_TITLE.test(b));
      const n = bits.findIndex((b) => NAME_TITLE.test(b));
      if (c > n && n >= 0) countryCol = c - n - 1;
      continue;
    }
    let number;
    let rest;
    if (bits.length > 1 && bits[0] === '') { number = ++next; rest = bits.slice(1); } // empty number column
    else if (bits.length === 1 || Number.isNaN(Number(bits[0]))) { number = ++next; rest = bits; }
    else { number = Number(bits[0]); next = Math.max(next, number); rest = bits.slice(1); }
    const [name, ...info] = rest;
    if (!name) continue;

    // Which of the next two columns is the country? Without a title row, short codes such as "MY"
    // only count in the last column; a full country name counts in either.
    let col = countryCol;
    if (col < 0) col = findCountry(info[1], { codes: true }) ? 1 : findCountry(info[0]) ? 0 : 1;
    const country = findCountry(info[col], { codes: true });
    const row = { number, name, crew: info[col === 0 ? 1 : 0] || '' };
    if (country) row.country = country;
    else if (info[col]) row.unknownCountry = info[col];
    rows.push(row);
  }
  return rows;
}

// Numbers used by more than one dancer: [{ number, names }]
export function duplicateNumbers(parts) {
  const by = new Map();
  for (const p of parts) by.set(Number(p.number), [...(by.get(Number(p.number)) || []), p.name]);
  return [...by].filter(([, names]) => names.length > 1).map(([number, names]) => ({ number, names }));
}
