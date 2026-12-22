import { useEngine } from '../hooks/useEngine';

export function Footer() {
  const engine = useEngine();
  return (
    <footer className="py-8 text-center text-sm text-slate-500 dark:text-slate-300">
      <p>Smart Textile · {engine.footer} · Seamless 512×512 tiles</p>
    </footer>
  );
}
