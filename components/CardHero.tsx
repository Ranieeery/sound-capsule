'use client';

import { useEffect, useRef, useState } from 'react';
import { drawFallbackHero, FALLBACK_FONT_FAMILY } from '@/lib/fallbackHero';

const HERO_WIDTH = 432;
const HERO_HEIGHT = 230.4;
const PIXEL_RATIO = 2;

interface CardHeroProps {
  imageUrl: string | null;
  artist: string;
}

/**
 * Top 30% of the capsule. A Deezer artist photo when available, otherwise a
 * procedural geometric canvas (waveform lines, rings and the artist initials)
 * so the card always looks intentional.
 */
export function CardHero({ imageUrl, artist }: CardHeroProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  if (imageUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- plain <img> keeps the DOM export-friendly.
      <img
        src={imageUrl}
        alt=""
        draggable={false}
        decoding="sync"
        onError={() => setFailed(true)}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
      />
    );
  }

  return <FallbackCanvas artist={artist} />;
}

function FallbackCanvas({ artist }: { artist: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasNode: HTMLCanvasElement = canvas;

    let cancelled = false;

    function draw() {
      if (cancelled) return;

      canvasNode.width = Math.round(HERO_WIDTH * PIXEL_RATIO);
      canvasNode.height = Math.round(HERO_HEIGHT * PIXEL_RATIO);

      const context = canvasNode.getContext('2d');
      if (!context) return;

      context.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);

      // Canvas 2D cannot resolve CSS custom properties (`var(...)`); WebKit may
      // ignore the entire `font` assignment if it contains them.
      const computedFont = window.getComputedStyle(canvasNode).fontFamily.trim();
      const fontFamily =
        computedFont && !computedFont.includes('var(') ? computedFont : FALLBACK_FONT_FAMILY;

      drawFallbackHero(context, HERO_WIDTH, HERO_HEIGHT, artist, fontFamily);
    }

    draw();

    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) draw();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [artist]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ display: 'block', width: '100%', height: '100%' }}
    />
  );
}
