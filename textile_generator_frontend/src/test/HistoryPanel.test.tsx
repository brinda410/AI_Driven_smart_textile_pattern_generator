import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HistoryPanel } from '../components/HistoryPanel';

const items = [
  { id: 7, prompt: 'lotus jaal', style: 'paisley', status: 'completed', image_url: '/api/images/a.png', seam_score: 0.98, gen_time_ms: 21000, rating: 1 },
  { id: 8, prompt: 'ikat chevrons', style: 'ikat', status: 'completed', image_url: '/api/images/b.png', seam_score: 1.02, gen_time_ms: 20500 },
];
const page = (list: unknown[], total = list.length) => ({ items: list, total });
const api = vi.hoisted(() => ({ getHistory: vi.fn(), deleteGeneration: vi.fn() }));
vi.mock('../services/api', () => api);
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

describe('HistoryPanel', () => {
  it('lists generations with their measured seam score and rating', async () => {
    api.getHistory.mockResolvedValue(page(items));
    render(<HistoryPanel />);
    expect(await screen.findByText('lotus jaal')).toBeInTheDocument();
    expect(screen.getByText(/seam 0\.98/)).toBeInTheDocument();
    expect(screen.getByText(/👍/)).toBeInTheDocument();
  });

  it('asks for confirmation before deleting, then removes the item', async () => {
    api.getHistory.mockResolvedValueOnce(page(items)).mockResolvedValue(page([items[1]]));
    api.deleteGeneration.mockResolvedValue(undefined);
    render(<HistoryPanel />);
    fireEvent.click(await screen.findByLabelText('Delete "lotus jaal"'));
    expect(api.deleteGeneration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(api.deleteGeneration).toHaveBeenCalledWith(7));
    await waitFor(() => expect(screen.queryByText('lotus jaal')).not.toBeInTheDocument());
  });

  it('cancel keeps the item', async () => {
    api.getHistory.mockResolvedValue(page(items));
    api.deleteGeneration.mockClear();
    render(<HistoryPanel />);
    fireEvent.click(await screen.findByLabelText('Delete "ikat chevrons"'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.deleteGeneration).not.toHaveBeenCalled();
    expect(screen.getByText('ikat chevrons')).toBeInTheDocument();
  });

  it('labels an HD version as HD, not as a colourway', async () => {
    api.getHistory.mockResolvedValue(page([
      { id: 9, prompt: 'hd one', style: 'paisley', status: 'completed', parent_id: 7, size: 1024, kind: 'hd' },
      { id: 10, prompt: 'cw one', style: 'paisley', status: 'completed', parent_id: 7, size: 512, kind: 'colourway' },
    ]));
    render(<HistoryPanel />);
    expect(await screen.findByText(/HD ×2 · completed/)).toBeInTheDocument();
    expect(screen.getByText(/colourway · completed/)).toBeInTheDocument();
  });

  it('Open loads the design into the studio', async () => {
    api.getHistory.mockResolvedValue(page(items));
    const onSelect = vi.fn();
    render(<HistoryPanel onSelect={onSelect} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[1]);
    expect(onSelect).toHaveBeenCalledWith(items[1]);
  });

  it('shows every design: Load more fetches the next page until all are listed', async () => {
    const all = Array.from({ length: 45 }, (_, i) => ({ id: 100 - i, prompt: `design ${100 - i}`, style: 'ikat', status: 'completed' }));
    api.getHistory.mockReset();
    api.getHistory.mockImplementation(async (limit: number, offset: number) => page(all.slice(offset, offset + limit), all.length));
    render(<HistoryPanel />);
    expect(await screen.findByText('design 100')).toBeInTheDocument();
    expect(screen.queryByText('design 56')).not.toBeInTheDocument();
    expect(screen.getByText('20 of 45')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Load more/ }));
    expect(await screen.findByText('design 61')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Load more/ }));
    expect(await screen.findByText('design 56')).toBeInTheDocument();
    expect(screen.getByText('All 45')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument();
  });

  it('tells the studio which design was deleted, so it can clear the preview', async () => {
    api.getHistory.mockReset();
    api.getHistory.mockResolvedValue(page(items));
    api.deleteGeneration.mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    render(<HistoryPanel onDeleted={onDeleted} />);
    fireEvent.click(await screen.findByLabelText('Delete "lotus jaal"'));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(7));
  });
});
