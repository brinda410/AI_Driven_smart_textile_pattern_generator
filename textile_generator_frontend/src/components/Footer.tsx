import { useEngine } from '../hooks/useEngine';

export function Footer() {
  const engine = useEngine();
  return (
    <footer className="py-8 text-center text-sm text-slate-500 dark:text-slate-300">
      <p>Smart Textile · {engine.name === 'SD-Turbo' ? 'SD-Turbo with circular padding' : engine.name === 'FLUX' ? 'FLUX on Cloudflare + seam repair' : 'Lite renderer'} · Seamless 512×512 tiles</p>
    </footer>
  );
}
