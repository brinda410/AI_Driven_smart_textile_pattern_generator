import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from '../pages/LoginPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, ready: true, login: vi.fn(), register: vi.fn(), demo: vi.fn() }),
}));
vi.mock('../components/ThemeToggle', () => ({ ThemeToggle: () => null }));
vi.mock('../services/api', () => ({ getHealth: () => Promise.resolve({ status: 'healthy', backend: 'cloudflare' }) }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

function signUp(username: string, email: string, password = 'Goodpass123') {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Sign up' }));
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  return screen.getByRole('button', { name: 'Create account' });
}

describe('Sign up form', () => {
  it('says what is wrong with an email that has no @, instead of only greying out the button', () => {
    const button = signUp('weaver', 'weaver.example.com');
    expect(button).toBeDisabled();
    expect(screen.getByText(/full email address/i)).toBeInTheDocument();
  });

  it('says what is wrong with a username the server would refuse', () => {
    const button = signUp('ab', 'weaver@example.com');
    expect(button).toBeDisabled();
    expect(screen.getByText(/3-32 letters/i)).toBeInTheDocument();
  });

  it('refuses a username with a space before sending it (the server would reject it)', () => {
    const button = signUp('my name', 'weaver@example.com');
    expect(button).toBeDisabled();
    expect(screen.getByText(/no spaces/i)).toBeInTheDocument();
  });

  it('shows no hints and enables the button when everything is valid', () => {
    const button = signUp('weaver', 'weaver@example.com');
    expect(button).toBeEnabled();
    expect(screen.queryByText(/full email address/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/3-32 letters/i)).not.toBeInTheDocument();
  });
});
