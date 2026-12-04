'use client';

import { useEffect, useState, type ComponentType } from 'react';

// Mascot (Luma) Lottie animation. lottie-react (~250 KB) and the animation
// JSON (~110 KB) are both fetched only after the page has painted, in
// parallel, so they never sit in the page's first-load JavaScript.
type LottieProps = { animationData: object; loop?: boolean; autoplay?: boolean; className?: string };

let cache: Promise<[ComponentType<LottieProps>, object]> | null = null;

function loadMascot() {
  if (!cache) {
    cache = Promise.all([
      import('lottie-react').then((m) => m.default as unknown as ComponentType<LottieProps>),
      fetch('/Luma%20Left%20hand%20Animation.json').then((r) => r.json()),
    ]);
    cache.catch(() => { cache = null; });
  }
  return cache;
}

export default function MascotAnimation({ className }: { className?: string }) {
  const [loaded, setLoaded] = useState<{ Lottie: ComponentType<LottieProps>; data: object } | null>(null);

  useEffect(() => {
    let alive = true;
    loadMascot()
      .then(([Lottie, data]) => { if (alive) setLoaded({ Lottie, data }); })
      .catch(() => { /* decoration only */ });
    return () => { alive = false; };
  }, []);

  if (!loaded) return null;
  const { Lottie, data } = loaded;
  return <Lottie animationData={data} loop autoplay className={className} />;
}
