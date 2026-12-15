// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { render } from '../formats/markdown';
import type { RenderOptions } from '../formats/registry';
import { sanitize } from '../sanitize';

async function page(source: string, math: RenderOptions['math'] = 'typst'): Promise<HTMLElement> {
  const el = document.createElement('div');
  el.innerHTML = sanitize(await render(source, { math, frontMatter: false }));
  return el;
}

const count = (el: Element, selector: string) => el.querySelectorAll(selector).length;

describe('Typst math', () => {
  test('a formula in a line, and one with spaces inside as a block', async () => {
    const el = await page('The sum $sum_(i=1)^n i$ is:\n\n$ (n(n+1))/2 $\n');
    expect(count(el, 'p > math:not([display])')).toBe(1);
    expect(count(el, 'p.math > math[display=block] mfrac')).toBe(1);
    expect(el.querySelector('math')!.textContent).toBe('∑i=1ni');
    expect(count(el, '.math-error')).toBe(0);
  });

  test('a bracket left open is drawn, as Typst does', async () => {
    const el = await page('The story\n$ 12 +3 *4/3 (52x y c z $\nand the problem');
    expect(el.querySelector('.math')?.textContent).toBe('12+3∗43(52xycz');
    expect(el.textContent).toContain('The story');
    expect(el.textContent).toContain('and the problem');
    expect(el.textContent).not.toContain('$');
  });

  test('a block can span lines, use $$, and sit in a list or a quote', async () => {
    const el = await page('$\na &= b \\\n  &= c\n$\n\n$$ x^2 $$\n\n$$\ny\n$$\n\n- item\n\n  $ z $\n\n> $ q $\n');
    expect(count(el, 'p.math > math')).toBe(5);
    expect(count(el, '.math-aligned mtr')).toBe(2);
    expect(count(el, 'li p.math')).toBe(1);
    expect(count(el, 'blockquote p.math')).toBe(1);
  });

  test('a block inside a sentence', async () => {
    const el = await page('We know $ a^2 + b^2 = c^2 $ from school, and $$x$$ too.');
    expect(count(el, 'p > span.math > math[display=block]')).toBe(2);
    expect(el.textContent).toContain('from school');
  });

  test('a formula after a price', async () => {
    const el = await page('The value is $5 ($x$ in the model), $25/h ($z$), or $6.50 per day [$y$].');
    expect(Array.from(el.querySelectorAll('math'), (math) => math.textContent)).toEqual(['x', 'z', 'y']);
    expect(el.textContent).toBe('The value is $5 (x in the model), $25/h (z), or $6.50 per day [y].\n');
    const other = await page('$2, 3[$ and $2 + sqrt($');
    expect(count(other, 'math')).toBe(1);
    expect(count(other, '.math-error')).toBe(1);
  });

  test('a mistake in a $$ block inside a sentence says why', async () => {
    const el = await page('We know $$ sqrt( $$ from class.');
    expect(el.querySelector('.math-error')?.getAttribute('title')).toBe('Math: unclosed delimiter');
  });

  test('marks that Markdown uses stay part of the formula', async () => {
    const el = await page('$a_1 * b_1 * c$ and $x_(i)$, "$[a](b)$" and $n$th, ${x | x > 0}$');
    expect(count(el, 'math')).toBe(5);
    expect(count(el, 'em, a')).toBe(0);
  });

  test.each([
    'It costs $5 or $6.',
    'From $5-$10, or 5 $ and 6 $ today.',
    'It costs 5 $ and not 6 $.',
    'Set $HOME and $PATH, then $HOME/$USER.',
    '$ npm install\n$ npm test',
    'Rated $$ to $$$.',
    'Most places cost $$ near campus and $$ downtown.',
    'Mozilla/5.0 (${platform}) jsdom/${version}',
    'A lone $ sign, \\$x\\$, and `$x$`.',
    '    $ code $',
    '```\n$ x $\n```',
  ])('dollars that are not math stay as they are: %j', async (source) => {
    const el = await page(source);
    expect(count(el, 'math, .math, .math-error')).toBe(0);
    expect(el.textContent).toContain('$');
  });

  test('a formula with a mistake shows its source and says why', async () => {
    const el = await page('Here $a + foo(x)$ <b>is</b>\n\n$ <i>xx</i> $\n');
    const [inline, block] = el.querySelectorAll('.math-error');
    expect(inline!.textContent).toBe('$a + foo(x)$');
    expect(inline!.getAttribute('title')).toBe('Math: unknown variable: foo');
    expect(block!.textContent).toBe('$ <i>xx</i> $');
    expect(count(el, 'i')).toBe(0);
  });

  test('LaTeX gets a hint instead of nonsense', async () => {
    const el = await page('$e^{i\\pi}$ and $"a\\nb"$');
    expect(count(el, '.math-error')).toBe(1);
    expect(el.querySelector('.math-error')!.getAttribute('title')).toContain('choose LaTeX');
  });

  test('escaped and quoted dollars are part of the formula', async () => {
    const el = await page('$"price" = \\$5$ and $"$" + x$');
    expect(Array.from(el.querySelectorAll('math'), (math) => math.textContent)).toEqual(['price=$5', '$+x']);
  });
});

describe('LaTeX math', () => {
  test('is drawn once, without its source after it', async () => {
    const el = await page('Euler: $e^{i\\pi} + 1 = 0$, and it costs $5 or $6.\n\n$$\n\\int_0^1 x\\,dx\n$$\n', 'latex');
    expect(count(el, 'math')).toBe(2);
    expect(count(el, 'p.math math[display=block]')).toBe(1);
    expect(el.querySelector('math')!.textContent).toBe('eiπ+1=0');
    expect(el.textContent).toContain('it costs $5 or $6.');
  });

  test('a mistake shows the source and the reason', async () => {
    const el = await page('$\\frac{a}$', 'latex');
    expect(el.querySelector('.math-error')?.textContent).toBe('$\\frac{a}$');
    expect(el.querySelector('.math-error')!.getAttribute('title')).toContain('Math: ');
  });
});

test('math can be turned off', async () => {
  const el = await page('$x^2$\n\n$$\ny\n$$\n', 'off');
  expect(count(el, 'math')).toBe(0);
  expect(el.textContent).toContain('$x^2$');
});
