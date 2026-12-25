// LED look. The screen adds no colours of its own: text is white or black, whichever suits the picture,
// and the picture is softened only as much as that text needs. Stored on event.display:
//   backdrop: url                background for every screen
//   catBackdrops: {catId: url}   overrides it for one category
//   dim: 0-80 or null            how much the picture is softened, in %. null = automatic
//   text: 'white' | 'black' | null   null = automatic

const clamp = (v, max) => Math.min(max, Math.max(0, v));
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (l) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

// Grey level (0-1) that text must be measured against for a 4.5:1 contrast.
const DARK_ENOUGH = toSrgb(1.05 / 4.5 - 0.05); // white text needs the picture this dark
const LIGHT_ENOUGH = toSrgb(0.05 * 4.5 - 0.05); // black text needs it this light

// rgba: pixels of a small copy of the picture. Returns { text, dim }: the text colour that needs the
// least softening, judged on the hardest 2% of the picture.
export function readPicture(rgba) {
  const grey = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]].map((v) => linear(v / 255));
    grey.push(toSrgb(0.2126 * r + 0.7152 * g + 0.0722 * b));
  }
  if (!grey.length) return { text: 'white', dim: 40 };
  grey.sort((x, y) => x - y);
  const hi = grey[Math.floor((grey.length - 1) * 0.98)], lo = grey[Math.floor((grey.length - 1) * 0.02)];
  // a picture full of strong contrasts fights with small text even where the average is fine
  const busy = Math.min(60, Math.max(0, Math.round((hi - lo - 0.3) * 130)));
  const white = Math.max(busy, dimNeeded('white', hi, lo)), black = Math.max(busy, dimNeeded('black', hi, lo));
  return { text: black < white || (black === white && hi + lo > 1) ? 'black' : 'white', dim: Math.min(white, black), white, black };
}

function dimNeeded(text, hi, lo) {
  const need = text === 'white' ? (hi > DARK_ENOUGH ? 1 - DARK_ENOUGH / hi : 0) : (lo < LIGHT_ENOUGH ? (LIGHT_ENOUGH - lo) / (1 - lo) : 0);
  return Math.ceil(need * 100);
}

// A battle category has three LED screens: the audition, the bracket and the live matchup. Anything else shows
// the bracket. This also covers events saved with the older battle screens.
export function screenMode(mode, cat) {
  if (['battlelist', 'qualifiers'].includes(mode)) return 'bracket';
  return cat?.type === 'battle' && ['stage', 'ranking'].includes(mode) ? 'bracket' : mode || 'logo';
}

// auto: result of readPicture, or null while the picture is loading or when there is none.
export function ledTheme(display = {}, categoryId = null, auto = null) {
  const backdrop = (categoryId && display.catBackdrops?.[categoryId]) || display.backdrop || null;
  const text = ['white', 'black'].includes(display.text) && backdrop ? display.text : auto?.text || 'white';
  const own = display.dim === null || display.dim === undefined || Number.isNaN(Number(display.dim)) ? null : clamp(Number(display.dim), 80);
  const [fg, bg] = text === 'black' ? ['#0b0b0c', '#ffffff'] : ['#ffffff', '#0b0b0c'];
  return { backdrop, text, dim: own ?? auto?.[text] ?? 40, vars: { '--fg': fg, '--bg': bg } };
}
