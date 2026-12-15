export type MathClass =
  | 'normal' | 'binary' | 'closing' | 'fence' | 'large' | 'opening' | 'punctuation' | 'relation' | 'unary' | 'vary';

// What a character is in math, which decides the space around it. From
// Unicode's MathClass.txt with Typst's changes. `vary` is a sign that can be
// binary (a − b) or not (−b). Characters not listed here are `normal`.
const ranges: [MathClass, RegExp][] = [
  ['binary', /^[\u{5c}\u{b7}\u{d7}\u{f7}\u{2022}\u{2040}\u{2044}\u{204e}\u{2061}-\u{2062}\u{214b}\u{2214}-\u{2219}\u{2227}-\u{222a}\u{2238}\u{223e}\u{2240}\u{228c}-\u{228e}\u{2293}-\u{22a1}\u{22b9}-\u{22bd}\u{22c4}-\u{22c7}\u{22c9}-\u{22cc}\u{22ce}-\u{22cf}\u{22d2}-\u{22d3}\u{2305}-\u{2306}\u{233d}\u{25b2}-\u{25b9}\u{25bc}-\u{25c5}\u{25ca}-\u{25cb}\u{25e6}\u{25eb}-\u{25ec}\u{25f8}-\u{25ff}\u{2605}-\u{2606}\u{27c7}\u{27ce}-\u{27cf}\u{27d1}\u{27e0}-\u{27e5}\u{29b6}-\u{29b9}\u{29c0}-\u{29c1}\u{29c4}-\u{29c8}\u{29d6}-\u{29d7}\u{29e2}\u{29eb}\u{29f5}-\u{29f7}\u{29fa}-\u{29fb}\u{29fe}-\u{29ff}\u{2a22}-\u{2a58}\u{2a5a}-\u{2a65}\u{2a71}-\u{2a72}\u{2af4}-\u{2af6}\u{2afb}\u{2afd}-\u{2afe}]/u],
  ['closing', /^[\u{29}\u{5d}\u{7d}\u{2309}\u{230b}\u{231d}\u{231f}\u{23b1}\u{2773}\u{27c6}\u{27e7}\u{27e9}\u{27eb}\u{27ed}\u{27ef}\u{2984}\u{2986}\u{2988}\u{298a}\u{298c}\u{298e}\u{2990}\u{2992}\u{2994}\u{2996}\u{2998}\u{29d9}\u{29db}\u{29fd}]/u],
  ['fence', /^[\u{7c}\u{2016}\u{2980}\u{2982}\u{2999}-\u{299a}]/u],
  ['large', /^[\u{606}-\u{607}\u{2140}\u{220f}-\u{2211}\u{221a}-\u{221c}\u{222b}-\u{2233}\u{22c0}-\u{22c3}\u{27cc}\u{27d5}-\u{27d9}\u{29f8}-\u{29f9}\u{2a00}-\u{2a21}\u{2afc}\u{2aff}\u{1eef0}-\u{1eef1}]/u],
  ['opening', /^[\u{28}\u{5b}\u{7b}\u{2308}\u{230a}\u{231c}\u{231e}\u{23b0}\u{2772}\u{27c5}\u{27e6}\u{27e8}\u{27ea}\u{27ec}\u{27ee}\u{2983}\u{2985}\u{2987}\u{2989}\u{298b}\u{298d}\u{298f}\u{2991}\u{2993}\u{2995}\u{2997}\u{29d8}\u{29da}\u{29fc}]/u],
  ['punctuation', /^[\u{2c}\u{3b}\u{3f}\u{a1}\u{bf}\u{60c}\u{2010}\u{2012}-\u{2014}\u{2063}]/u],
  ['relation', /^[\u{3a}\u{3c}-\u{3e}\u{2020}-\u{2021}\u{204f}-\u{2050}\u{2190}-\u{21b3}\u{21b6}-\u{21b7}\u{21ba}-\u{21ff}\u{2208}-\u{220d}\u{221d}\u{2223}-\u{2226}\u{2234}-\u{2237}\u{2239}-\u{223d}\u{2241}-\u{228b}\u{228f}-\u{2292}\u{22a2}-\u{22a3}\u{22a6}-\u{22b8}\u{22c8}\u{22cd}\u{22d0}-\u{22d1}\u{22d4}-\u{22ed}\u{22f2}-\u{22ff}\u{2322}-\u{2323}\u{233f}\u{237c}\u{27c2}-\u{27c4}\u{27c8}-\u{27cb}\u{27cd}\u{27d2}-\u{27d4}\u{27da}-\u{27df}\u{27f0}-\u{27ff}\u{2900}-\u{297f}\u{29ce}-\u{29d5}\u{29df}\u{29e1}\u{29e3}-\u{29e6}\u{29f4}\u{2a59}\u{2a66}-\u{2a70}\u{2a73}-\u{2ae0}\u{2ae2}-\u{2af0}\u{2af2}-\u{2af3}\u{2af7}-\u{2afa}\u{2b00}-\u{2b11}\u{2b30}-\u{2b4c}\u{2b95}]/u],
  ['unary', /^[\u{ac}\u{2200}-\u{2201}\u{2203}-\u{2204}\u{2206}-\u{2207}]/u],
  ['vary', /^[\u{2b}\u{b1}\u{2212}-\u{2213}]/u],
];

const known = new Map<string, MathClass>();

export function classOf(char: string): MathClass {
  let found = known.get(char);
  if (!found) known.set(char, (found = ranges.find(([, chars]) => chars.test(char))?.[0] ?? 'normal'));
  return found;
}
