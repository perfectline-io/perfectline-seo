import { describe, expect, it } from 'vitest';
import { isAllowed, parseRobots, pathMatches } from './robots.ts';

const can = (text: string, path: string, agent = 'Googlebot') =>
  isAllowed(parseRobots(text), agent, path);

describe('robots.txt', () => {
  it('lets the longest rule win, and Allow on a tie', () => {
    const text = 'User-agent: *\nAllow: /a\nDisallow: /a/b\nAllow: /x\nDisallow: /x';
    expect(can(text, '/a/c')).toBe(true);
    expect(can(text, '/a/b')).toBe(false);
    expect(can(text, '/x')).toBe(true);
  });
  it('uses the crawler’s own group instead of the one for everyone', () => {
    const text =
      'User-agent: *\nDisallow: /\n\nUser-agent: googlebot\nUser-agent: Bingbot\nDisallow: /private';
    expect(can(text, '/')).toBe(true);
    expect(can(text, '/private', 'bingbot')).toBe(false);
    expect(can(text, '/', 'Other')).toBe(false);
  });
  it('allows everything without a rule, and with an empty one', () => {
    expect(can('', '/')).toBe(true);
    expect(can('Disallow: /\nnonsense', '/')).toBe(true);
    expect(can('User-agent: *\nDisallow:', '/')).toBe(true);
  });
  it('skips comments and collects sitemaps', () => {
    const r = parseRobots(
      '\uFEFFUser-agent: * # all\r\nDisallow: /a # b\r\nSitemap: https://example.com/s.xml',
    );
    expect(r.sitemaps).toEqual(['https://example.com/s.xml']);
    expect(isAllowed(r, 'x', '/a')).toBe(false);
  });
  it.each([
    ['/a', '/abc', true],
    ['/*.pdf$', '/x/y.pdf', true],
    ['/*.pdf$', '/x/y.pdf?z', false],
    ['/a$', '/ab', false],
    ['/a$', '/a', true],
    ['/a*b*c', '/a1b2c3', true],
    ['/a*b*c', '/a1c2', false],
    ['/ab*b$', '/ab', false],
    ['/a*', '/b', false],
  ])('matches %s against %s: %s', (pattern, path, expected) => {
    expect(pathMatches(pattern, path)).toBe(expected);
  });
});
