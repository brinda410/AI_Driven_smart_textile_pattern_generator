import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProductionTools } from '../components/generator/ProductionTools';
import type { GenerationStatus } from '../types';

const api = vi.hoisted(() => ({
  getPalette: vi.fn(),
  getLearning: vi.fn(),
  rateGeneration: vi.fn(),
  makeColourway: vi.fn(),
  makeHd: vi.fn(),
  exportUrl: (id: number, layout: string, w: number, dpi: number) => `/api/generations/${id}/export?layout=${layout}&width_cm=${w}&dpi=${dpi}`,
}));
vi.mock('../services/api', () => api);
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const gen: GenerationStatus = { id: 3, status: 'completed', prompt: 'lotus', style: 'batik', variant: 'botanical', size: 512, rating: null };

function setup(overrides: Partial<GenerationStatus> = {}) {
  api.getPalette.mockResolvedValue({ colours: [{ hex: '#7f1d1d', coverage: 0.6 }, { hex: '#fbbf24', coverage: 0.4 }], screens: 2 });
  api.getLearning.mockResolvedValue([
    { style: 'batik', ratings: 3, best: 'botanical', variants: [{ variant: 'botanical', likes: 3, dislikes: 0, ratings: 3, preference: 0.8 }] },
  ]);
  const onShow = vi.fn();
  const onTrack = vi.fn();
  render(<ProductionTools generation={{ ...gen, ...overrides }} onShow={onShow} onTrack={onTrack} />);
  return { onShow, onTrack };
}

describe('ProductionTools', () => {
  it('shows colour separation with a screen count', async () => {
    setup();
    expect(await screen.findByText('2 screens for screen / rotary print')).toBeInTheDocument();
    expect(screen.getByText(/#7f1d1d 60%/)).toBeInTheDocument();
  });

  it('shows what the learner has learned for this style', async () => {
    setup();
    expect(await screen.findByText('80% · 3 rated')).toBeInTheDocument();
  });

  it('a like is sent to the server and the updated design is shown', async () => {
    const liked = { ...gen, rating: 1 };
    api.rateGeneration.mockResolvedValue(liked);
    const { onShow } = setup();
    fireEvent.click(screen.getByLabelText('Like'));
    await waitFor(() => expect(api.rateGeneration).toHaveBeenCalledWith(3, 1));
    await waitFor(() => expect(onShow).toHaveBeenCalledWith(liked));
  });

  it('colourway creates a child design and shows it', async () => {
    const child = { ...gen, id: 4, parent_id: 3 };
    api.makeColourway.mockResolvedValue(child);
    const { onShow } = setup();
    fireEvent.click(screen.getByText('Indigo Dabu'));
    await waitFor(() => expect(api.makeColourway).toHaveBeenCalledWith(3, ['#172554', '#1d4ed8', '#e0e7ff']));
    await waitFor(() => expect(onShow).toHaveBeenCalledWith(child));
  });

  it('export link carries layout, width and DPI, and blocks oversized files', async () => {
    setup();
    const link = screen.getByText(/Download 2953×2953px/).closest('a')!;
    expect(link.getAttribute('href')).toBe('/api/generations/3/export?layout=half_drop&width_cm=50&dpi=150');
    fireEvent.change(screen.getByLabelText('Panel width'), { target: { value: '140' } });
    fireEvent.change(screen.getByLabelText('Resolution'), { target: { value: '300' } });
    expect(screen.getByText(/Too large/)).toBeInTheDocument();
    expect(screen.getByText(/Download 16535×16535px/).closest('a')).not.toHaveAttribute('href');
  });

  it('warns when the print enlarges a 512 px tile, and offers HD', async () => {
    const { onTrack } = setup();
    expect(screen.getByText(/1\.8× enlarged: make HD first/)).toBeInTheDocument();
    api.makeHd.mockResolvedValue({ ...gen, id: 9, status: 'processing' });
    fireEvent.click(screen.getByRole('button', { name: 'Make HD ×2' }));
    await waitFor(() => expect(onTrack).toHaveBeenCalled());
  });

  it('an HD design needs no enlargement and shows an HD badge', async () => {
    setup({ size: 1024 });
    expect(screen.getByText('HD 1024px')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make HD ×2' })).not.toBeInTheDocument();
  });
});
