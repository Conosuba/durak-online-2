import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LoadingScreen from './LoadingScreen.jsx';

const FILES = [...'SCDH'].flatMap(s => [...'23456789TJQKA'].map(r => `/cards/${r + s}.webp`))
  .concat('/cards/XR.webp', '/cards/XB.webp', '/assets/images/durak-logo.webp', '/assets/images/loading-screen.webp');

const mount = document.getElementById('splash');
const root = createRoot(mount);

function Boot() {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let done = 0;
    for (const src of FILES) {
      const img = new Image();
      img.onload = img.onerror = () => setLoaded(Math.round((100 * ++done) / FILES.length));
      img.src = src;
    }
    const failsafe = setTimeout(() => setLoaded(100), 10000); // при плохой сети не держим на заставке
    return () => clearTimeout(failsafe);
  }, []);
  const finish = useCallback(() => {
    mount.querySelector('.loading-screen').classList.add('done');
    setTimeout(() => { root.unmount(); mount.remove(); }, 450);
  }, []);
  return <LoadingScreen loaded={loaded} onComplete={finish} />;
}

root.render(<Boot />);
