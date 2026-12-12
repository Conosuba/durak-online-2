import React, { useEffect, useState } from 'react';
import './LoadingScreen.css';

const SRC = '/assets/images/loading-screen.webp';

// loaded — доля реально загруженных файлов (0..100): таймер не обгоняет загрузку.
export default function LoadingScreen({ onComplete, loaded = 100 }) {
  const [tick, setTick] = useState(0);
  const progress = Math.min(tick, loaded);

  useEffect(() => {
    const interval = setInterval(() => setTick(prev => Math.min(prev + 1, 100)), 50);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (progress >= 100) onComplete?.();
  }, [progress, onComplete]);

  return (
    <div className="loading-screen">
      {/* картинка целиком, без обрезки; полоса и подпись лежат поверх нарисованных */}
      <div className="loading-art">
        <img src={SRC} className="loading-background" alt="Дурак Онлайн" draggable="false" />
        <div className="loading-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
          <div className="loading-progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="loading-text">Загрузка... {progress}%</div>
      </div>
    </div>
  );
}
