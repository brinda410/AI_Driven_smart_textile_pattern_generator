import type { PatternId, StyleId } from '../types';

/** Curated palettes: three inks each (dark, mid, light) so they read well on fabric.
 *  Heritage = traditional dye families; Market = colour stories used in current apparel and home ranges. */
export interface Palette {
  name: string;
  group: 'Heritage' | 'Market';
  colours: [string, string, string];
}

export const PALETTES: Palette[] = [
  { name: 'Bandhani Sindoor', group: 'Heritage', colours: ['#7f1d1d', '#dc2626', '#fbbf24'] },
  { name: 'Indigo Dabu', group: 'Heritage', colours: ['#172554', '#1d4ed8', '#e0e7ff'] },
  { name: 'Ajrakh Night', group: 'Heritage', colours: ['#1e1b4b', '#991b1b', '#f5e6c8'] },
  { name: 'Peacock Zari', group: 'Heritage', colours: ['#134e4a', '#0d9488', '#d4af37'] },
  { name: 'Kalamkari Earth', group: 'Heritage', colours: ['#3f2a1d', '#b45309', '#fef3c7'] },
  { name: 'Banarasi Plum', group: 'Heritage', colours: ['#3b0764', '#9333ea', '#fde68a'] },
  { name: 'Sage & Clay', group: 'Market', colours: ['#3f4a3c', '#9caf88', '#e8d5c4'] },
  { name: 'Terracotta Sun', group: 'Market', colours: ['#7c2d12', '#ea580c', '#fde3c8'] },
  { name: 'Coastal Linen', group: 'Market', colours: ['#1e3a5f', '#7fa7c9', '#f5f0e6'] },
  { name: 'Blush Bridal', group: 'Market', colours: ['#831843', '#f472b6', '#fdf2f8'] },
  { name: 'Mustard Mod', group: 'Market', colours: ['#1f2937', '#ca8a04', '#fef9c3'] },
  { name: 'Emerald Luxe', group: 'Market', colours: ['#022c22', '#059669', '#d1fae5'] },
];

/** Design starters: a complete brief (prompt, technique, motif, colours) aimed at a real product. */
export interface Starter {
  label: string;
  product: string;
  prompt: string;
  style: StyleId;
  pattern: PatternId | null;
  palette: string;
}

export const STARTERS: Starter[] = [
  { label: 'Bridal saree', product: 'Saree body', prompt: 'lotus blossoms and peacocks in a royal jaal, fine zari detailing', style: 'paisley', pattern: 'royal_paisley', palette: 'Banarasi Plum' },
  { label: 'Summer kurta', product: 'Apparel', prompt: 'small scattered jasmine buds, airy and fresh, cotton print', style: 'block_print', pattern: 'jaipuri_floral', palette: 'Coastal Linen' },
  { label: 'Festive dupatta', product: 'Dupatta', prompt: 'concentric dot mandalas with sunburst rays, celebratory', style: 'bandhani', pattern: 'mandala', palette: 'Bandhani Sindoor' },
  { label: 'Home cushion', product: 'Home décor', prompt: 'bold geometric star lattice, modern heritage, balanced spacing', style: 'block_print', pattern: 'ajrakh_star', palette: 'Ajrakh Night' },
  { label: 'Resort scarf', product: 'Accessories', prompt: 'tropical leaves and hibiscus with crackle wax texture', style: 'batik', pattern: 'floral_batik', palette: 'Terracotta Sun' },
  { label: 'Menswear shirt', product: 'Apparel', prompt: 'tiny repeating diamond motif, subtle, tone-on-tone', style: 'ikat', pattern: 'diamond_ikat', palette: 'Indigo Dabu' },
  { label: 'Upholstery', product: 'Furnishing', prompt: 'large flowing paisley with vines, rich and dense', style: 'paisley', pattern: 'floral_buta', palette: 'Emerald Luxe' },
  { label: 'Kids wear', product: 'Apparel', prompt: 'playful wavy stripes with tiny dots, cheerful', style: 'bandhani', pattern: 'leheriya', palette: 'Mustard Mod' },
];

export const paletteByName = (name: string) => PALETTES.find((p) => p.name === name) ?? PALETTES[0];
