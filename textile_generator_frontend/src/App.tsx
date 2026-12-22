import { useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { ControlPanel } from './components/generator/ControlPanel';
import { Preview } from './components/generator/Preview';
import { HealthCard } from './components/HealthCard';
import { Footer } from './components/Footer';
import { HistoryPanel } from './components/HistoryPanel';
import { ProductionTools } from './components/generator/ProductionTools';
import { paletteByName, type Starter } from './data/presets';
import { formFromDesign } from './utils/designInfo';
import { LoginPage } from './pages/LoginPage';
import { useGenerator } from './hooks/useGenerator';
import { useEngine } from './hooks/useEngine';
import { useAuth } from './context/AuthContext';
import type { GenerationStatus, PatternId, StyleId } from './types';

function Studio() {
  const { styles, loading, previewUrl, status, generate, show, track } = useGenerator();

  const [prompt, setPrompt] = useState('intricate geometric floral pattern');
  const [style, setStyle] = useState<StyleId>('bandhani');
  const [pattern, setPattern] = useState<PatternId | null>(null);
  const [primaryColor, setPrimaryColor] = useState('#881337');
  const [secondaryColor, setSecondaryColor] = useState('#F59E0B');
  const [steps, setSteps] = useState(1);
  const [seed, setSeed] = useState<number | null>(null);
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [exactColours, setExactColours] = useState(true);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const engine = useEngine();

  const patterns = styles.find((s) => s.id === style)?.patterns ?? [];
  const canGenerate = prompt.trim().length >= 3 && !loading && styles.length > 0;

  const onStyle = (s: StyleId) => {
    setStyle(s);
    setPattern(null);
  };

  const onStarter = (s: Starter) => {
    const pal = paletteByName(s.palette);
    setPrompt(s.prompt);
    setStyle(s.style);
    setPattern(s.pattern);
    setPrimaryColor(pal.colours[0]);
    setSecondaryColor(pal.colours[2]);
  };

  // Opening a design from History brings back the settings that made it, so Generate continues from it.
  const onOpen = (g: GenerationStatus) => {
    show(g);
    const f = formFromDesign(g);
    setPrompt(f.prompt);
    setStyle(f.style);
    setPattern(f.pattern);
    if (f.color_1) setPrimaryColor(f.color_1);
    if (f.color_2) setSecondaryColor(f.color_2);
    if (f.exact_colours != null) setExactColours(f.exact_colours);
    setSeed(f.seed);
    if (f.steps) setSteps(f.steps);
    document.getElementById('generator')?.scrollIntoView({ behavior: 'smooth' });
  };

  const onGenerate = () => {
    if (!canGenerate) return;
    generate({
      prompt: prompt.trim(),
      style,
      pattern: pattern ?? undefined,
      color_1: primaryColor,
      color_2: secondaryColor,
      seed,
      num_inference_steps: steps,
      // never send what this generator would silently ignore
      reference_image: engine.referenceNote ? referenceImage : null,
      exact_colours: exactColours,
    });
  };

  // Keyboard shortcuts: G to generate, / to focus the prompt
  const onGenerateRef = useRef(onGenerate);
  onGenerateRef.current = onGenerate;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || el?.isContentEditable) return;
      if (e.key === 'g') {
        e.preventDefault();
        onGenerateRef.current();
      } else if (e.key === '/') {
        e.preventDefault();
        promptRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 transition-colors">
      <Header />
      <main className="pt-16">
        <Hero />
        <section className="py-8">
          <div className="w-full px-4 space-y-6">
            <HealthCard />
            <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-2 gap-8 items-start">
              <ControlPanel
                prompt={prompt}
                style={style}
                pattern={pattern}
                patterns={patterns}
                primaryColor={primaryColor}
                secondaryColor={secondaryColor}
                steps={steps}
                seed={seed}
                referenceImage={referenceImage}
                loading={loading}
                promptRef={promptRef}
                onPrompt={setPrompt}
                onStyle={onStyle}
                onPattern={setPattern}
                onPrimary={setPrimaryColor}
                onSecondary={setSecondaryColor}
                onSteps={setSteps}
                onSeed={setSeed}
                onReferenceImage={setReferenceImage}
                onGenerate={onGenerate}
                disableGenerate={!canGenerate}
                stylesLoaded={styles.length > 0}
                onStarter={onStarter}
                exactColours={exactColours}
                onExactColours={setExactColours}
              />
              <div className="space-y-6">
                <Preview previewUrl={previewUrl} status={status} loading={loading} />
                {status?.status === 'completed' && <ProductionTools generation={status} onShow={show} onTrack={track} />}
              </div>
            </div>
            <HistoryPanel
              generationStatus={status}
              onSelect={onOpen}
              // a deleted design must not stay in the preview, where its tools would fail
              onDeleted={(id) => status?.id === id && show(null)}
            />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) {
    return (
      <div className="min-h-screen grid place-items-center bg-slate-50 dark:bg-slate-950">
        <span className="h-8 w-8 border-2 border-primary-400/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    );
  }
  return user ? children : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><Studio /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
