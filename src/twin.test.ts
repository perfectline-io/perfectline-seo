import { describe, expect, it } from 'vitest';
import { contentRoots, parseHtml } from './html.ts';
import { toMarkdown } from './markdown.ts';
import { linkDifference, markdownSays, pageSays, toWords, wordDifference } from './twin.ts';

const BASE = 'https://example.com/docs/';

function convert(body: string, ignore: string[] = []) {
  const roots = contentRoots(parseHtml(`<body>${body}</body>`), ignore);
  const markdown = toMarkdown(roots, BASE, ignore);
  const page = pageSays(roots, BASE, ignore);
  const twin = markdownSays(markdown, BASE);
  return { markdown, words: wordDifference(page, twin), links: linkDifference(page, twin), page };
}

const compare = (body: string, markdown: string) => {
  const page = pageSays(contentRoots(parseHtml(`<body>${body}</body>`)), BASE);
  const twin = markdownSays(markdown, BASE);
  return { words: wordDifference(page, twin), links: linkDifference(page, twin) };
};

describe('toMarkdown', () => {
  const cases: [string, string, string][] = [
    [
      'headings and paragraphs',
      '<h1>Hi <em>you</em></h1><p>One\n  two</p>',
      '# Hi *you*\n\nOne two\n',
    ],
    ['a line break', '<p>One<br>two</p>', 'One\\\ntwo\n'],
    [
      'a break inside a link',
      '<p><a href="/a">One<br>two</a></p>',
      '[One two](https://example.com/a)\n',
    ],
    [
      'relative links',
      '<p>See <a href="../x?a=1">this</a>.</p>',
      'See [this](https://example.com/x?a=1).\n',
    ],
    ['a link inside the page', '<p><a href="#top">Up</a></p>', 'Up\n'],
    ['brackets in a link', '<p><a href="/a_(b)">x</a></p>', '[x](https://example.com/a_%28b%29)\n'],
    ['spaces outside the marks', '<p>a<b> b </b>c</p>', 'a **b** c\n'],
    [
      'formatting characters',
      '<p>2 * 3 [x] a_b _c_ &lt;div&gt; `q`</p>',
      '2 \\* 3 \\[x\\] a_b \\_c\\_ \\<div> \\`q\\`\n',
    ],
    ['text that looks like an entity', '<p>&amp;amp; and AT&amp;T</p>', '\\&amp; and AT&T\n'],
    [
      'text that looks like a list',
      '<p>1. one</p><p>- two</p><p># three</p>',
      '1\\. one\n\n\\- two\n\n\\# three\n',
    ],
    ['nested lists', '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>', '- a\n  - b\n- c\n'],
    ['a list that starts at 3', '<ol start="3"><li>a</li><li>b</li></ol>', '3. a\n4. b\n'],
    ['paragraphs in a list', '<ul><li><p>a</p><p>b</p></li></ul>', '- a\n\n  b\n'],
    ['code', '<p>Run <code>a `b`</code></p>', 'Run `` a `b` ``\n'],
    [
      'a code block',
      '<pre><code class="language-ts">a\n  b &lt;c&gt;\n</code></pre>',
      '```ts\na\n  b <c>\n```\n',
    ],
    ['a code block with fences in it', '<pre>```\nx\n```</pre>', '````\n```\nx\n```\n````\n'],
    ['a quote', '<blockquote><p>a</p><p>b</p></blockquote>', '> a\n>\n> b\n'],
    [
      'a table',
      '<table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td><td>3</td></tr></table>',
      '| A | B |\n| --- | --- |\n| 1\\|2 | 3 |\n',
    ],
    [
      'a table without a header',
      '<table><caption>C</caption><tr><td colspan="2">1</td></tr></table>',
      'C\n\n|  |  |\n| --- | --- |\n| 1 |  |\n',
    ],
    ['definitions', '<dl><dt>Term</dt><dd>Meaning</dd></dl>', '**Term**\n\nMeaning\n'],
    ['details', '<details><summary>Q?</summary><p>A.</p></details>', '**Q?**\n\nA.\n'],
    [
      'a card',
      '<a href="/c"><h3>Title</h3><p>Text</p></a>',
      '### [Title](https://example.com/c)\n\nText\n',
    ],
    [
      'images',
      '<p><img src="/a.png" alt="A cat"><img src="/b.png" alt=""></p>',
      '![A cat](https://example.com/a.png)\n',
    ],
    ['a rule', '<p>a</p><hr><p>b</p>', 'a\n\n---\n\nb\n'],
    ['an unknown element', '<my-box>kept <x-y>text</x-y></my-box>', 'kept text\n'],
  ];
  it.each(cases)('converts %s', (_, html, expected) => {
    const r = convert(html);
    expect(r.markdown).toBe(expected);
    expect(r.words).toBeUndefined();
    expect(r.links).toBeUndefined();
  });

  it.each([
    [
      'links inside code',
      '<p><code>get(<a href="/k">key</a>, b)</code></p>',
      '`get(`[`key`](https://example.com/k)`, b)`\n',
    ],
    ['a bar outside a table', '<p>a|b and <code>c|d</code></p>', 'a|b and `c|d`\n'],
    ['no link in a code block', '<pre>see <a href="/x">x</a></pre>', '```\nsee x\n```\n'],
    ['a space in an address', '<p><a href="mailto:a at b">a</a></p>', '[a](mailto:a%20at%20b)\n'],
  ])('found on real pages: %s', (_, html, expected) => {
    const r = convert(html);
    expect(r).toMatchObject({ markdown: expected, words: undefined, links: undefined });
  });

  it('leaves out menus, scripts, hidden parts and what the config ignores', () => {
    const r = convert(
      '<main><nav>Menu</nav><script>x()</script><p hidden>no</p><p aria-hidden="true">no</p><p class="ad big">no</p><p>Yes</p></main><footer>no</footer>',
      ['.ad'],
    );
    expect(r.markdown).toBe('Yes\n');
    expect(r.words).toBeUndefined();
  });

  it('puts an h1 from outside <main> first', () => {
    expect(convert('<header><h1>Top</h1></header><main><p>Text</p></main>').markdown).toBe(
      '# Top\n\nText\n',
    );
  });

  it('uses the body without its header and footer when there is no <main>', () => {
    expect(convert('<header>H</header><div>Text</div><footer>F</footer>').markdown).toBe('Text\n');
  });

  it('keeps the words of awkward nesting', () => {
    const r = convert(
      '<div>loose <span>text</span><table><tr><td><ul><li>a</li><li>b</li></ul><pre>x  y</pre></td></tr></table><ul><p>stray</p><li><h3>t</h3><a href="/q"><div>card</div></a></li></ul></div>',
    );
    expect(r.words).toBeUndefined();
    expect(r.links).toBeUndefined();
  });
});

describe('the comparison', () => {
  it('reads a minus or a point next to formatting as the page does', () => {
    for (const body of [
      '<p>base × 2<sup><em>n</em>−1</sup></p>',
      '<p>a <b>−5</b> b <em>n</em>-1</p>',
      '<p><b>3</b>.5 and <s>9</s>,5</p>',
    ])
      expect(convert(body).words, body).toBeUndefined();
    expect(compare('<p>costs −5</p>', 'costs *5*').words).toContain('-5');
  });

  it('sees a number that changed', () => {
    expect(compare('<p>It costs $29 a month</p>', 'It costs $19 a month').words).toBe(
      '1 word missing ($29), 1 word not on the page ($19); it differs after "It costs"',
    );
  });
  it.each([
    ['1.5 GB', '15 GB'],
    ['-5 °C', '5 °C'],
    ['5%', '5'],
    ['€5', '$5'],
  ])('tells %s from %s', (a, b) => {
    expect(compare(`<p>${a}</p>`, b).words).toBeDefined();
  });
  it('sees a missing paragraph, an added one and another order', () => {
    expect(compare('<p>one</p><p>two</p>', 'one').words).toBe(
      '1 word missing (two); it differs after "one"',
    );
    expect(compare('<p>one</p>', 'one\n\nbuy now').words).toContain(
      '2 words not on the page (buy now)',
    );
    expect(compare('<p>one two</p>', 'two one').words).toBe(
      'the same words in another order; it differs from the start',
    );
  });
  it('shortens long lists', () => {
    expect(compare(`<p>${'a b c d e f g h i j'}</p>`, '').words).toContain('(a b c d e f g h …)');
  });
  it('sees links that differ', () => {
    expect(compare('<p><a href="/a">x</a></p>', '[x](/b)').links).toBe(
      '1 link missing (https://example.com/a), 1 link not on the page (https://example.com/b)',
    );
  });
  it('does not ask for a link that has nothing to read', () => {
    expect(compare('<p>a<a href="/x"><svg></svg></a></p>', 'a').links).toBeUndefined();
  });
  it('accepts Markdown written by hand', () => {
    const md =
      '---\ntitle: x\n---\nTitle\n=====\n\n* One __two__ [a\nlink](/l "Title")\n* <https://example.com/z>\n\n~~~js\ncode | x\n~~~\n\nA &amp; B, `c\nd` <br> e';
    const html =
      '<h1>Title</h1><ul><li>One two <a href="/l">a link</a></li><li><a href="/z">https://example.com/z</a></li></ul><pre>code | x</pre><p>A &amp; B, <code>c d</code> e</p>';
    expect(compare(html, md)).toEqual({ words: undefined, links: undefined });
  });
  it('takes a link to a page and one to its Markdown for the same', () => {
    const html = '<p><a href="/a.html#x">a</a> <a href="/b/">b</a></p>';
    expect(compare(html, '[a](/a.md#x) [b](/b/index.md)').links).toBeUndefined();
    expect(compare(html, '[a](/a.md#y) [b](/b/index.md)').links).toBeDefined();
  });
  it('keeps buttons that open an answer, not the ones that do something', () => {
    const r = convert(
      '<h2><button>Q1</button></h2><button aria-expanded="false">Q2</button><button>Copy</button>',
    );
    expect(r.markdown).toBe('## Q1\n\nQ2\n');
    expect(r.words).toBeUndefined();
  });
  it('reads words the same however they are punctuated', () => {
    expect(toWords('“Hello”, wo\u00adrld — it’s 10:30!')).toEqual([
      'Hello',
      'world',
      'its',
      '10:30',
    ]);
  });
});
