import { describe, it, expect } from 'vitest';
import { newSideRanges } from '../src/index.js';

describe('newSideRanges (D7)', () => {
  it('maps +c,d to c…c+d−1, d omitted = 1 line, d = 0 = empty', () => {
    const patch = [
      '@@ -1,3 +1,4 @@ fn a',
      '+x',
      ' y',
      '@@ -10 +12 @@',
      '-old',
      '+new',
      '@@ -20,2 +30,0 @@',
      '-gone',
    ].join('\n');
    expect(newSideRanges(patch)).toEqual([
      { start: 1, end: 4 },
      { start: 12, end: 12 },
    ]);
  });

  it('keeps every header (no 5-header cap)', () => {
    const patch = Array.from({ length: 8 }, (_, i) => `@@ -${i * 10 + 1},1 +${i * 10 + 1},2 @@`).join('\n');
    expect(newSideRanges(patch)).toHaveLength(8);
  });

  it('returns no ranges for a missing patch (binary) or a deleted file', () => {
    expect(newSideRanges(null)).toEqual([]);
    expect(newSideRanges(undefined)).toEqual([]);
    expect(newSideRanges('@@ -1,5 +0,0 @@\n-a\n-b')).toEqual([]);
  });

  it('ignores body lines that look like headers', () => {
    expect(newSideRanges('@@ -1 +1 @@\n+@@ -1 +99,5 @@')).toEqual([{ start: 1, end: 1 }]);
  });
});
