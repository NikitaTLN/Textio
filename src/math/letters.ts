/** How letters look. `italic` unset means the usual way: Latin and small Greek
    letters lean, capital Greek and digits don't. */
export interface Look {
  alphabet?: 'sans' | 'script' | 'round-script' | 'fraktur' | 'double' | 'mono';
  bold?: boolean;
  italic?: boolean;
}

// Unicode's math alphabets lie one after another in this order.
const latinSets = ['bold', 'italic', 'bold-italic', 'script', 'bold-script', 'fraktur', 'double', 'bold-fraktur',
  'sans', 'bold-sans', 'sans-italic', 'bold-sans-italic', 'mono'];
const greekSets = ['bold', 'italic', 'bold-italic', 'bold-sans', 'bold-sans-italic'];
const digitSets = ['bold', 'double', 'sans', 'bold-sans', 'mono'];
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const GREEK = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ';
const DIGITS = '0123456789';

// Letters that had a place in Unicode before the alphabets did, each followed
// by its styled form.
const placed: Record<string, string> = {
  italic: 'hℎħℏאℵבℶגℷדℸ',
  script: 'BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ',
  fraktur: 'CℭHℌIℑRℜZℨ',
  double: 'CℂHℍNℕPℙQℚRℝZℤ∑⅀ΓℾΠℿγℽπℼ',
};

function pick(char: string, set: string): string {
  const early = Array.from(placed[set] ?? '');
  const found = early.indexOf(char);
  if (found >= 0 && found % 2 === 0) return early[found + 1]!;
  for (const [chars, sets, start] of [[LATIN, latinSets, 0x1d400], [GREEK, greekSets, 0x1d6a8], [DIGITS, digitSets, 0x1d7ce]] as const) {
    const at = Array.from(chars).indexOf(char);
    if (at >= 0 && sets.includes(set)) return String.fromCodePoint(start + sets.indexOf(set) * chars.length + at);
  }
  return char;
}

/** The character that looks the way `look` asks for. */
function styled(char: string, { alphabet, bold, italic }: Look): string {
  const latin = LATIN.includes(char);
  const greek = GREEK.includes(char);
  const heavy = bold ? 'bold-' : '';
  if (alphabet === 'double' || alphabet === 'mono') {
    const found = pick(char, alphabet);
    if (found !== char) return found;
  } else if (alphabet === 'fraktur' && latin) {
    return pick(char, `${heavy}fraktur`);
  } else if (alphabet && alphabet !== 'sans' && latin) {
    // The selector after a script letter asks for its formal or its round form.
    return pick(char, `${heavy}script`) + (alphabet === 'script' ? '\ufe00' : '\ufe01');
  }
  const slanted = italic ?? (!greek || GREEK.indexOf(char) > GREEK.indexOf('∇'));
  const set = [bold || (alphabet === 'sans' && greek) ? 'bold' : '', alphabet === 'sans' ? 'sans' : '', slanted ? 'italic' : ''];
  return pick(char, set.filter(Boolean).join('-'));
}

/** Text in the given look, with upright letters unless `italic` is set. */
export const word = (text: string, look: Look): string =>
  look.bold || look.alphabet || look.italic
    ? Array.from(text, (char) => styled(char, { ...look, italic: look.italic ?? false })).join('')
    : text;

/** One variable. Browsers slant a single letter by themselves, so a plain `x`
    stays an `x`, which also copies as one. */
export function variable(text: string, look: Look): { text: string; upright: boolean } {
  const out = styled(text, look);
  const known = LATIN.includes(text) || GREEK.includes(text);
  if (known && out === pick(text, 'italic')) return { text, upright: false };
  return { text: out, upright: known && out === text };
}
