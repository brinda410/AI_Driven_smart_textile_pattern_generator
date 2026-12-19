import { describe, expect, it } from 'vitest';
import { PALETTES, STARTERS, paletteByName } from '../data/presets';

const luma = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('curated palettes', () => {
  it('are valid hex triples ordered dark to light', () => {
    for (const p of PALETTES) {
      expect(p.colours).toHaveLength(3);
      p.colours.forEach((c) => expect(c).toMatch(/^#[0-9a-f]{6}$/i));
      expect(luma(p.colours[0])).toBeLessThan(luma(p.colours[2]));
    }
  });

  it('have enough ground/motif contrast to print a readable design', () => {
    // ground = colours[0], motif = colours[2]; a low contrast pair gives a muddy, near-solid print
    for (const p of PALETTES) expect(luma(p.colours[2]) - luma(p.colours[0])).toBeGreaterThan(60);
  });

  it('have unique names', () => {
    expect(new Set(PALETTES.map((p) => p.name)).size).toBe(PALETTES.length);
  });
});

describe('design starters', () => {
  it('each point at a real palette and a known style', () => {
    const styles = ['bandhani', 'batik', 'ikat', 'block_print', 'paisley'];
    for (const s of STARTERS) {
      expect(PALETTES.map((p) => p.name)).toContain(s.palette);
      expect(styles).toContain(s.style);
      expect(s.prompt.length).toBeGreaterThan(10);
      expect(s.prompt.length).toBeLessThanOrEqual(300);
    }
  });

  it('falls back to the first palette for an unknown name', () => {
    expect(paletteByName('nope')).toBe(PALETTES[0]);
  });
});
