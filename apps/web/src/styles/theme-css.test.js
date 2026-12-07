import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest runs from apps/web (the workspace); tests do not process CSS, so read the file itself.
const css = readFileSync(path.resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

/** The body of the first block that starts with `selector {`. */
function block(selector) {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  return '';
}

describe('theme stylesheet', () => {
  it('defines the same roles for the light and the dark theme', () => {
    const names = (b) => [...b.matchAll(/(--t-[\w-]+):/g)].map((m) => m[1]).sort();
    const light = names(block(':root'));
    const dark = names(block(":root[data-theme='dark']"));
    expect(light.length).toBeGreaterThan(50);
    expect(dark).toEqual(light);
  });

  it('turns every animation and transition off for reduced motion and performance mode', () => {
    const media = block('@media (prefers-reduced-motion: reduce)');
    expect(media).toMatch(/animation: none !important/);
    expect(media).toMatch(/transition: none !important/);
    expect(css).toMatch(
      /:root\[data-motion='reduced'\] \*,[\s\S]*?animation: none !important;\s*transition: none !important;/,
    );
  });

  it('starts every keyframe from the hidden state, so switching animation off shows the content', () => {
    for (const name of ['rise', 'draw', 'fade', 'ring', 'grow-y', 'grow-x', 'tick', 'toast']) {
      const kf = block(`@keyframes ${name}`);
      expect(kf, name).toMatch(/from \{/);
      expect(kf, name).not.toMatch(/\bto \{/);
    }
  });

  it('loads fonts from the bundle only (the security policy allows no outside fonts)', () => {
    expect(css).not.toMatch(/fonts\.googleapis|https?:\/\//);
    expect(css).toMatch(/@import '@fontsource\/gloock'/);
    expect(css).toMatch(/@import '@fontsource-variable\/schibsted-grotesk'/);
  });
});
