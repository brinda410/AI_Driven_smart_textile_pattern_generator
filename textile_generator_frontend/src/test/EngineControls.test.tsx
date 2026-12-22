import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { ControlPanel } from '../components/generator/ControlPanel';
import { ENGINES, settingsSummary } from '../hooks/useEngine';

// The live site runs FLUX on Cloudflare: it ignores steps, seed and the reference image.
vi.mock('../services/api', () => ({ getHealth: () => Promise.resolve({ status: 'healthy', backend: 'cloudflare' }) }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

function renderPanel() {
  const noop = vi.fn();
  render(
    <ControlPanel
      prompt="lotus jaal"
      style="bandhani"
      pattern={null}
      patterns={[]}
      primaryColor="#881337"
      secondaryColor="#F59E0B"
      steps={1}
      seed={null}
      referenceImage={null}
      loading={false}
      promptRef={createRef()}
      onPrompt={noop}
      onStyle={noop}
      onPattern={noop}
      onPrimary={noop}
      onSecondary={noop}
      onSteps={noop}
      onSeed={noop}
      onReferenceImage={noop}
      onGenerate={noop}
      stylesLoaded
      onStarter={noop}
      exactColours
      onExactColours={noop}
    />,
  );
}

describe('Controls match the generator the server runs (FLUX)', () => {
  it('does not offer steps or a seed that FLUX would ignore', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('Advanced Model Settings'));
    expect(await screen.findByText(/nothing to set here/i)).toBeInTheDocument();
    expect(screen.queryByText(/Denoising Steps/)).not.toBeInTheDocument();
    expect(screen.queryByText('Randomize')).not.toBeInTheDocument();
  });

  it('does not claim "1 denoising step · seed random" under the Generate button', async () => {
    renderPanel();
    expect(await screen.findByText('FLUX: fixed 4 steps, no seed')).toBeInTheDocument();
    expect(screen.queryByText(/denoising step/)).not.toBeInTheDocument();
  });

  it('does not take a reference image it would silently ignore', async () => {
    renderPanel();
    expect(await screen.findByText(/work only with the local SD-Turbo model/i)).toBeInTheDocument();
    expect(screen.queryByText('Upload a file or drag and drop')).not.toBeInTheDocument();
    expect(screen.queryByText('Indigo Bandhani')).not.toBeInTheDocument();
  });

  it('shows no report figure numbers in the app', async () => {
    renderPanel();
    await screen.findByText(/work only with the local SD-Turbo model/i);
    expect(screen.queryByText(/Figure \d/)).not.toBeInTheDocument();
  });
});

describe('settingsSummary', () => {
  it('lists steps and seed for the local model, seed only for the lite renderer', () => {
    expect(settingsSummary(ENGINES.diffusion, 2, 42)).toBe('2 denoising steps · seed 42');
    expect(settingsSummary(ENGINES.diffusion, 1, null)).toBe('1 denoising step · seed random');
    expect(settingsSummary(ENGINES.procedural, 3, 7)).toBe('seed 7');
  });
});
