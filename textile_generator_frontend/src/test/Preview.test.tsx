import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { Preview } from '../components/generator/Preview';
import { PatternSelector } from '../components/generator/PatternSelector';
import { PromptInput } from '../components/generator/PromptInput';
import type { GenerationStatus } from '../types';

const files = vi.hoisted(() => ({ saveFile: vi.fn() }));
vi.mock('../utils/download', () => files);
vi.mock('../services/api', () => ({ getHealth: () => Promise.resolve({ status: 'healthy', backend: 'cloudflare' }) }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const design: GenerationStatus = {
  id: 12,
  status: 'completed',
  prompt: 'lotus jaal',
  style: 'bandhani',
  image_url: '/api/images/a.png',
  model_used: 'flux-1-schnell (Cloudflare) + seam repair + colour lock',
  seam_score: 0.54,
};

describe('Preview before the first design', () => {
  it('does not claim the sample is a seamless tile', () => {
    render(<Preview previewUrl={null} status={null} loading={false} />);
    expect(screen.queryByText('Seamless tile')).not.toBeInTheDocument();
  });

  it('does not download the sample as "design_undefined"', () => {
    files.saveFile.mockClear();
    render(<Preview previewUrl={null} status={null} loading={false} />);
    fireEvent.click(screen.getByText('Download PNG'));
    expect(files.saveFile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Generate a pattern first');
  });
});

describe('Preview of a design', () => {
  it('names the spec sheet after the design, so two Bandhani designs do not overwrite each other', () => {
    files.saveFile.mockClear();
    render(<Preview previewUrl={design.image_url!} status={design} loading={false} />);
    fireEvent.click(screen.getByText('Export Spec Sheet'));
    expect(files.saveFile).toHaveBeenCalledWith(expect.any(Blob), 'textile_cad_spec_bandhani_design_12.json');
  });

  it('wraps the model name between words, not in the middle of "Cloudflare"', () => {
    render(<Preview previewUrl={design.image_url!} status={design} loading={false} />);
    const model = screen.getByText(design.model_used!);
    expect(model).toHaveClass('break-words');
    expect(model).not.toHaveClass('break-all');
  });

  it('shows the measured seam score as the badge', () => {
    render(<Preview previewUrl={design.image_url!} status={design} loading={false} />);
    expect(screen.getByText('Seam score 0.54')).toBeInTheDocument();
  });
});

describe('Form labels', () => {
  it('the Pattern Type list and the prompt box are named by their labels', () => {
    render(
      <>
        <PatternSelector value={null} onChange={vi.fn()} patterns={[{ id: 'mandala', name: 'Mandala', description: 'Circles' }]} />
        <PromptInput value="" onChange={vi.fn()} />
      </>,
    );
    expect(screen.getByLabelText('Pattern Type').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Prompt').tagName).toBe('TEXTAREA');
  });
});
