import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ColorPicker } from '../components/generator/ColorPicker';

function setup() {
  const onPrimary = vi.fn();
  const onSecondary = vi.fn();
  render(<ColorPicker primary="#881337" secondary="#f59e0b" onPrimaryChange={onPrimary} onSecondaryChange={onSecondary} />);
  return { onPrimary, onSecondary };
}

describe('ColorPicker hex boxes', () => {
  it('accepts a typed or pasted hex code, with or without #, in any case', () => {
    const { onPrimary, onSecondary } = setup();
    fireEvent.change(screen.getByLabelText('Ground hex code'), { target: { value: '#3B0764' } });
    expect(onPrimary).toHaveBeenCalledWith('#3b0764');
    fireEvent.change(screen.getByLabelText('Motif hex code'), { target: { value: 'FDE68A' } });
    expect(onSecondary).toHaveBeenCalledWith('#fde68a');
  });

  it('ignores an incomplete or invalid code and restores the real colour on blur', () => {
    const { onPrimary } = setup();
    const box = screen.getByLabelText('Ground hex code') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '#3B07' } });
    fireEvent.change(box, { target: { value: 'not a colour' } });
    expect(onPrimary).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(box.value).toBe('#881337');
  });
});
