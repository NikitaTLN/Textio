// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { sanitize } from '../sanitize';
import { render } from './markdown';

async function page(source: string): Promise<HTMLElement> {
  const el = document.createElement('div');
  el.innerHTML = sanitize(await render(source, { math: 'typst', frontMatter: false }));
  return el;
}

describe('highlights', () => {
  test.each([
    ['so ==much more== here', 'much more'],
    ['==one==', 'one'],
    ['**==bold==** and more', 'bold'],
    ['in==side==word', 'side'],
    ['==two\nlines==', 'two\nlines'],
    ['==⚠  Look here. ⚠==', '⚠  Look here. ⚠'],
  ])('%j', async (source, text) => {
    const el = await page(source);
    expect(Array.from(el.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual([text]);
    expect(el.textContent).not.toContain('==');
  });

  test('other marks work inside', async () => {
    const el = await page('==a **b** `c` $d$== and ==e==');
    expect(el.querySelectorAll('mark').length).toBe(2);
    expect(el.querySelector('mark strong')?.textContent).toBe('b');
    expect(el.querySelector('mark code')?.textContent).toBe('c');
    expect(el.querySelector('mark math')).not.toBeNull();
  });

  test.each(['Read ==https://a.example== now', 'See the site ==at https://a.example== now', '==https://a.example/?b==c now'])(
    'a web address in one ends with it: %j', async (source) => {
      const el = await page(source);
      expect(el.querySelector('mark a')?.getAttribute('href')).toBe(/https[^=]*/.exec(source)![0]);
      expect(el.querySelector('mark')!.textContent).toBe(/==(.*?)==/.exec(source)![1]);
      expect(el.textContent!.trim()).toBe(source.replaceAll('==', ''));
    });

  test('equal signs in code or after a backslash don\'t end one', async () => {
    expect((await page('==if `a==b` then==')).querySelector('mark')?.textContent).toBe('if a==b then');
    expect((await page('==a \\== b==')).querySelector('mark')?.textContent).toBe('a == b');
  });

  test.each(['if a == b and c == d', '`==x==`', 'a === b === c', '====', '\\==x==', 'Title\n=====\n\n==', '```\n==x==\n```'])(
    'equal signs that are not marks stay: %j', async (source) => {
      expect((await page(source)).querySelector('mark')).toBeNull();
    });
});

describe('comments', () => {
  test('in a line and over many lines, they are left out', async () => {
    const el = await page('Seen %%not seen%% again.\n\n%%\nhidden\n\n# hidden too\n%%\n\nThe end.\n\n%% one line %%\n');
    expect(el.textContent!.replace(/\s+/g, ' ').trim()).toBe('Seen again. The end.');
    expect(el.querySelector('h1')).toBeNull();
  });

  test('a lone pair of percent signs is text', async () => {
    expect((await page('%%bash\n\nand so on')).textContent).toContain('%%bash');
    expect((await page('`%%x%%`')).textContent).toContain('%%x%%');
  });

  test('text after a long one is shown, and nothing of the comment', async () => {
    const el = await page('%%\nhidden\n\nhidden\n%% # seen');
    expect(el.querySelector('h1')?.textContent).toBe('seen');
    expect(el.textContent).not.toContain('hidden');
  });

  test('one in a list item ends with the item', async () => {
    const el = await page('- item\n\n  %%\n  hidden\n\n  hidden\n  %%\n- %%\n\nseen\n\n%%\n\nend');
    expect(el.textContent).not.toContain('hidden');
    expect(Array.from(el.querySelectorAll(':scope > p'), (p) => p.textContent)).toEqual(['seen', '%%', 'end']);
  });
});

describe('callouts', () => {
  test('have a kind, a title, and a body', async () => {
    const el = await page('> [!Tip] Read *this*\n> The body\n>\n> - a list\n');
    const callout = el.querySelector('div.callout')!;
    expect(callout.getAttribute('data-kind')).toBe('tip');
    expect(callout.querySelector('.callout-title')?.innerHTML).toBe('Read <em>this</em>');
    expect(callout.querySelector('p:not(.callout-title)')?.textContent).toBe('The body');
    expect(callout.querySelector('li')?.textContent).toBe('a list');
    expect(el.querySelector('blockquote')).toBeNull();
  });

  test('without a title, the kind is the title', async () => {
    const el = await page('> [!NOTE]\n> Body\n\n> [!warning]\n');
    expect(Array.from(el.querySelectorAll('.callout-title'), (title) => title.textContent)).toEqual(['Note', 'Warning']);
    expect(el.querySelectorAll('.callout')[1]!.children.length).toBe(1);
  });

  test('can fold, and can sit in each other', async () => {
    const el = await page('> [!faq]- Why?\n> Because\n> > [!todo]+ Inner\n> > Text\n');
    const outer = el.querySelector('details')!;
    expect(outer.open).toBe(false);
    expect(outer.querySelector('summary')?.textContent).toBe('Why?');
    expect(outer.querySelector('details')?.open).toBe(true);
  });

  test('an ordinary quote stays a quote', async () => {
    const el = await page('> Just a quote\n> [!tip] not first\n');
    expect(el.querySelector('.callout')).toBeNull();
    expect(el.querySelector('blockquote')).not.toBeNull();
  });
});

describe('links between notes', () => {
  test.each([
    ['[[My note]]', 'My%20note.md', 'My note', 'My note.md'],
    ['[[My note|shown]]', 'My%20note.md', 'shown', 'My note.md'],
    ['[[Note#Part two]]', 'Note.md#Part%20two', 'Note › Part two', 'Note.md'],
    ['[[#Below]]', '#Below', 'Below', null],
    ['[[sub/plan.org]]', 'sub/plan.org', 'sub/plan.org', 'sub/plan.org'],
    ['![[Other note]]', 'Other%20note.md', 'Other note', 'Other note.md'],
  ])('%s', async (source, href, text, vault) => {
    const a = (await page(source)).querySelector('a')!;
    expect(a.getAttribute('href')).toBe(href);
    expect(a.textContent).toBe(text);
    expect(a.getAttribute('data-vault')).toBe(vault);
  });

  test('an image can have a width', async () => {
    const img = (await page('![[shot 1.png|300]]')).querySelector('img')!;
    expect(img.getAttribute('src')).toBe('shot%201.png');
    expect(img.getAttribute('data-vault')).toBe('shot 1.png');
    expect(img.alt).toBe('shot 1.png');
    expect(img.getAttribute('width')).toBe('300');
  });

  test('nothing in a name becomes markup', async () => {
    const el = await page('[[<img src=x onerror=alert(1)>]] ![["onerror="alert(1).png]] [[javascript:alert(1)]]');
    expect(el.querySelector('[onerror], a[href^="javascript:" i]')).toBeNull();
  });

  test.each(['`[[x]]`', '[[ ]]', 'a[[1]', '[text](url)'])('not a note link: %s', async (source) => {
    expect((await page(source)).querySelector('[data-vault]')).toBeNull();
  });
});

test('the name of a block is left out, an exponent is not', async () => {
  const el = await page('A thought ^idea-1\n\nAn area in m ^2 and x ^n\n');
  expect(el.querySelector('p')?.id).toBe('^idea-1');
  expect(el.querySelector('p')?.textContent).toBe('A thought');
  expect(el.textContent).toContain('m ^2 and x ^n');
});
