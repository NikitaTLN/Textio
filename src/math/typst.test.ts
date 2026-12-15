// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { sanitize } from '../sanitize';
// Formulas and the MathML that Typst 0.15.1 itself makes of them
// (`typst compile --features html -f html`). To add one, run it through Typst.
import reference from './reference.tsv?raw';
import { renderTypst } from './typst';

// Typst writes some accents as combining marks, Textio as the marks alone.
const marks: Record<string, string> = {
  '\u0300': '`', '\u0301': '´', '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0306': '˘', '\u0307': '˙', '\u0308': '¨',
  '\u030a': '˚', 'ˆ': '^', '˜': '~', '\u20d6': '←', '\u20d7': '→',
};

const isRow = (el: Element) => el.localName === 'mrow' || el.localName === 'mstyle';

const list = (el: Element): string[] =>
  Array.from(el.children).flatMap((child) => (child.localName === 'mspace' ? [] : isRow(child) ? list(child) : [shape(child)]));

const slot = (el: Element): string => {
  const inside = isRow(el) ? list(el) : [shape(el)];
  return inside.length === 1 ? inside[0]! : `[${inside.join(' ')}]`;
};

/** An element as its name and parts, without rows and spaces: `mfrac(1, x)`.
    Upright letters get a ° after them. */
function shape(el: Element): string {
  const name = el.localName;
  if (['mi', 'mo', 'mn', 'mtext'].includes(name)) {
    const text = el.textContent!.replace(/[\ufe00\ufe01\ufe0e]/g, '').replace(/\u00a0/g, ' ').trim();
    if (marks[text]) return marks[text];
    if (el.getAttribute('mathvariant') === 'normal' || (name === 'mo' && /^[\p{L}∇]$/u.test(text))) return `${text}°`;
    // Typst writes slanted letters, Textio leaves the slant to the browser.
    return /^[\u{1d434}-\u{1d467}\u{1d6e2}-\u{1d71b}ℎͰ-Ͽ]$/u.test(text) ? text.normalize('NFKC') : text;
  }
  if (name === 'msqrt') return `msqrt(${list(el).join(' ')})`;
  if (name === 'mtd') return list(el).join(' ');
  return `${name}(${Array.from(el.children, slot).join(', ')})`;
}

function structure(mathml: string): string {
  const page = document.createElement('div');
  page.innerHTML = mathml;
  return list(page.querySelector('math')!).join(' ');
}

const render = (source: string) => renderTypst(source, /^\s[^]*\s$/.test(source));

test('every reference formula has the structure Typst gives it', () => {
  const lines = reference.trimEnd().split('\n').map((line) => line.split('\t') as [string, string]);
  expect(lines.length).toBeGreaterThan(150);
  for (const [formula, typst] of lines) {
    const mathml = render(formula.slice(1, -1).replace(/\\n/g, '\n'));
    expect(structure(mathml), formula).toBe(structure(typst));
    expect(structure(sanitize(mathml)), `${formula}, sanitized`).toBe(structure(typst));
  }
});

describe('spacing follows Typst', () => {
  const spaces = (source: string) => {
    const page = document.createElement('div');
    page.innerHTML = render(source);
    return Array.from(page.querySelectorAll('mo'), (mo) => [mo.textContent, mo.getAttribute('lspace'), mo.getAttribute('rspace')]);
  };

  test('a minus between two terms has space around it, a sign has none', () => {
    expect(spaces('a - b')).toEqual([['−', '0.2222em', '0.2222em']]);
    expect(spaces('-b')).toEqual([['−', '0', '0']]);
    expect(spaces('a = -b')).toEqual([['=', '0.2778em', '0.2778em'], ['−', '0', '0']]);
  });

  test('scripts are set tight', () => {
    expect(spaces('x^(a + b)')).toEqual([['+', '0', '0']]);
  });
});

test('lines and bars over, under, and through a formula', () => {
  expect(sanitize(render('overline(a b)'))).toContain('<mrow class="math-over"><mi>a</mi><mi>b</mi></mrow>');
  expect(render('underline(a b)')).toContain('<mrow class="math-under">');
  expect(render('cancel(x)')).toContain('<mrow class="math-strike-up">');
  expect(render('cancel(x, cross: #true)')).toContain('<mrow class="math-strike-up math-strike-down">');
});

test('an i or j under an accent has no dot, and a wide accent stretches', () => {
  expect(structure(render('hat(i) arrow(j) hat(x) accent(i, hat, dotless: #false)'))).toBe('mover(ı, ^) mover(ȷ, →) mover(x, ^) mover(i, ^)');
  expect(render('hat(x)')).toContain('stretchy="false"');
  expect(render('hat(x + y)')).toContain('stretchy="true"');
});

test('bars around a tall fraction are as tall', () => {
  expect(sanitize(render(' abs(x/2) '))).toContain('minsize="2.4em"');
  expect(render(' abs(x) + (x/2) ')).not.toContain('minsize');
  expect(render('abs(x/2)')).not.toContain('minsize');
});

test('brackets stretch only around something tall', () => {
  expect(render('f(x + 1)')).not.toContain('stretchy="true"');
  for (const tall of ['(x/2)', '(sum)', '(x^2)', '[((x/2))]', 'abs(sqrt(x))']) expect(render(tall), tall).toContain('stretchy="true"');
});

test('names from older versions of Typst still work', () => {
  expect(structure(render('diff x angle.l a angle.r A sect B a plus.circle b planck.reduce')))
    .toBe('∂ x ⟨ a ⟩ A ∩ B a ⊕ b ℏ');
});

test.each([
  ['xx', 'unknown variable: xx'],
  ['x2', 'unknown variable: x2'],
  ['foo(x)', 'unknown variable: foo'],
  ['arrow.foo', 'unknown symbol modifier: foo'],
  ['x^', 'expected expression'],
  ['/ 2', 'unexpected /'],
  ['sqrt()', 'missing argument: radicand'],
  ['frac(a)', 'missing argument: denom'],
  ['root(a)', 'missing argument: radicand'],
  ['abs(a, b)', 'unexpected argument'],
  ['"open', 'unclosed string'],
  ['vec(a', 'unclosed delimiter'],
])('%s is refused: %s', (source, reason) => {
  expect(() => renderTypst(source, true)).toThrow(reason);
});

test('text in a formula cannot become markup', () => {
  const html = renderTypst('"<img src=x onerror=alert(1)>" < a > "<b>" & \\<', true);
  expect(html).not.toMatch(/<(?:img|b)\b/);
});

test('a formula nested thousands deep throws at worst', () => {
  for (const open of ['(', 'sqrt(', 'x^', '1/(']) {
    try {
      renderTypst(open.repeat(20000), true);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
    }
  }
});

test('a short formula cannot fill the memory', () => {
  const lines = '\\ '.repeat(1250), marks = '& '.repeat(1250), commas = ', '.repeat(1250), rows = '; '.repeat(1250);
  expect(renderTypst(`a ${lines}a ${marks}`, true).length).toBeLessThan(1_000_000);
  for (const matrix of [`mat(a ${commas}${rows})`, `mat(a ${marks}${rows})`]) {
    expect(() => renderTypst(matrix, true)).toThrow('the matrix is too large');
  }
  expect(renderTypst('x primes(#90000000)', true).length).toBeLessThan(1000);
});

test('short rows in a matrix are filled up', () => {
  const page = document.createElement('div');
  page.innerHTML = renderTypst('mat(1, 2; 3)', true);
  expect(Array.from(page.querySelectorAll('mtr'), (line) => line.querySelectorAll('mtd').length)).toEqual([2, 2]);
});
