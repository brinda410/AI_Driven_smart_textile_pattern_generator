import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircleIcon, EyeIcon, EyeSlashIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';
import { useEngine, useHealth } from '../hooks/useEngine';

const RULES: [string, (p: string, u: string) => boolean][] = [
  ['8+ characters', (p) => p.length >= 8],
  ['Upper & lower case', (p) => /[a-z]/.test(p) && /[A-Z]/.test(p)],
  ['A number', (p) => /\d/.test(p)],
  ['Not your username', (p, u) => !u || !p.toLowerCase().includes(u.toLowerCase())],
];

// Same rules the server applies on sign-up, so the form can say what is wrong before it is sent.
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;

const TILES = ['/static/bandhani_blue.jpg', '/static/sample_1_ikat.jpg', '/static/bandhani_green.jpg', '/static/sample_0_bandhani.jpg'];

const inputClass =
  'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-primary-400 focus:ring-2 focus:ring-primary-500/40 transition';

export function LoginPage() {
  const { user, ready, login, register, demo } = useAuth();
  const navigate = useNavigate();
  const requested = (useLocation().state as { from?: string } | null)?.from;
  // Only allow same-app paths after login (no open redirect).
  const from = requested && /^\/(?![/\\])/.test(requested) ? requested : '/';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const engine = useEngine();
  const demoOn = Boolean(useHealth().health?.demo_login);
  const [busy, setBusy] = useState(false);

  if (ready && user) return <Navigate to={from} replace />;

  const isRegister = mode === 'register';
  const rulesOk = RULES.every(([, ok]) => ok(password, username));
  const usernameOk = isRegister ? USERNAME_RE.test(username) : username.trim().length >= 3;
  const emailOk = EMAIL_RE.test(email.trim());
  const canSubmit = usernameOk && password.length > 0 && (!isRegister || (rulesOk && emailOk));
  // Say why the button is disabled, but only once the customer has typed something in that box.
  const usernameHint =
    isRegister && username && !usernameOk ? 'Use 3-32 letters, numbers, . _ or - (no spaces)' : null;
  const emailHint = isRegister && email && !emailOk ? 'Enter a full email address, like name@example.com' : null;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    try {
      if (isRegister) await register(username.trim(), email.trim(), password);
      else await login(username.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const onDemo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await demo();
      navigate(from, { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 transition-colors">
      {/* Brand panel */}
      <div className="relative hidden lg:flex flex-col justify-between p-10 overflow-hidden">
        <div className="absolute inset-0 grid grid-cols-2 grid-rows-2">
          {TILES.map((src) => (
            <div key={src} className="bg-cover bg-center" style={{ backgroundImage: `url(${src})` }} />
          ))}
        </div>
        <div className="absolute inset-0 bg-gradient-to-br from-primary-900/95 via-slate-950/85 to-secondary-600/75" />
        <div className="relative flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="h-9 w-9 rounded-xl shadow-md" />
          <div className="leading-tight text-white">
            <p className="text-xs font-semibold text-primary-200">AI Textile</p>
            <p className="text-base font-black">Pattern Studio</p>
          </div>
        </div>
        <div className="relative space-y-4 text-white max-w-md">
          <h1 className="text-4xl font-black leading-tight">
            Seamless Indian textiles,{' '}
            <span className="bg-gradient-to-r from-primary-200 via-pink-200 to-violet-200 bg-clip-text text-transparent">generated in seconds.</span>
          </h1>
          <p className="text-sm text-slate-200 leading-relaxed">
            Bandhani, Batik, Ikat, Block Print and Paisley, {engine.loginLine}, with a measured seam score on every tile.
          </p>
        </div>
        <p className="relative text-xs text-slate-300">Your patterns are private to your account.</p>
      </div>

      {/* Form panel */}
      <div className="flex flex-col">
        <div className="flex justify-end p-4">
          <ThemeToggle />
        </div>
        <div className="flex-1 flex items-center justify-center px-4 pb-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="card-surface w-full max-w-md rounded-3xl p-8 shadow-xl"
          >
            <div className="flex items-center gap-2 lg:hidden mb-6">
              <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg" />
              <span className="font-black">Pattern Studio</span>
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400 flex items-center gap-1.5">
              <LockClosedIcon className="h-3.5 w-3.5" /> {isRegister ? 'New account' : 'Welcome back'}
            </span>
            <h2 className="text-2xl font-black mt-1">{isRegister ? 'Create your studio' : 'Log in to your studio'}</h2>

            <div className="mt-6 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 dark:bg-slate-800 p-1 text-sm font-bold" role="tablist">
              {(['login', 'register'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={`rounded-xl py-2 transition-all ${
                    mode === m ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m === 'login' ? 'Log in' : 'Sign up'}
                </button>
              ))}
            </div>

            <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{isRegister ? 'Username' : 'Username or email'}</span>
                <input
                  className={inputClass}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  maxLength={isRegister ? 32 : 254}
                  autoFocus
                  required
                  aria-invalid={Boolean(usernameHint)}
                  aria-describedby={usernameHint ? 'username-hint' : undefined}
                />
                {usernameHint && (
                  <span id="username-hint" className="block text-[11px] text-rose-600 dark:text-rose-400">
                    {usernameHint}
                  </span>
                )}
              </label>
              {isRegister && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Email</span>
                  <input
                    className={inputClass}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    maxLength={254}
                    required
                    aria-invalid={Boolean(emailHint)}
                    aria-describedby={emailHint ? 'email-hint' : undefined}
                  />
                  {emailHint && (
                    <span id="email-hint" className="block text-[11px] text-rose-600 dark:text-rose-400">
                      {emailHint}
                    </span>
                  )}
                </label>
              )}
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Password</span>
                <div className="relative">
                  <input
                    className={`${inputClass} pr-10`}
                    aria-label="Password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    maxLength={128}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeIcon className="h-4 w-4" /> : <EyeSlashIcon className="h-4 w-4" />}
                  </button>
                </div>
              </label>

              {isRegister && (
                <ul className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {RULES.map(([label, ok]) => {
                    const pass = ok(password, username) && password.length > 0;
                    return (
                      <li key={label} className={`flex items-center gap-1 ${pass ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                        <CheckCircleIcon className="h-3.5 w-3.5" /> {label}
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="submit"
                disabled={!canSubmit || busy}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-primary-500 via-secondary-500 to-accent-500 text-white font-bold py-3 shadow-xl shadow-primary-500/25 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
              >
                {busy && <span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {isRegister ? 'Create account' : 'Log in'}
              </button>
            </form>

            {demoOn && (
              <div className="mt-5">
                <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-400">
                  <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" /> or <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                </div>
                <button
                  type="button"
                  onClick={onDemo}
                  disabled={busy}
                  className="mt-4 w-full rounded-2xl border-2 border-primary-200 dark:border-primary-800 py-2.5 text-sm font-bold text-primary-700 dark:text-primary-300 hover:bg-primary-50 dark:hover:bg-primary-900/30 disabled:opacity-60 transition"
                >
                  Try it instantly as a guest
                </button>
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Public demo: accounts and designs are cleared when the server restarts.
                </p>
              </div>
            )}

            <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {isRegister ? 'Already have an account?' : 'New here?'}{' '}
              <button type="button" className="font-semibold text-primary-600 dark:text-primary-400 hover:underline" onClick={() => setMode(isRegister ? 'login' : 'register')}>
                {isRegister ? 'Log in' : 'Create an account'}
              </button>
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
