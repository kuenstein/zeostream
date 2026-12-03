import { useEffect, useMemo, useState } from 'react';
import { Film } from 'lucide-react';
import { upgradeImageUrl } from '../services/catalog';

interface MediaImageProps {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  fallbackText?: string;
  priority?: boolean;
}

function buildCandidates(src?: string, fallbackSrc?: string): string[] {
  const list: string[] = [];
  const push = (val?: string) => {
    const clean = String(val || '').trim();
    if (clean && (/^https:\/\//i.test(clean) || clean.startsWith('/api/dramas/')) && !list.includes(clean)) {
      list.push(clean);
    }
  };

  if (src) {
    const upgraded = upgradeImageUrl(src);
    push(upgraded);
    // If Metahub large fails on an older title, try medium then original small
    if (/^https:\/\/images\.metahub\.space\/(poster|background)\/large\//i.test(upgraded)) {
      push(upgraded.replace(/\/large\//i, '/medium/'));
    }
    push(src);
  }
  if (fallbackSrc) {
    push(upgradeImageUrl(fallbackSrc));
    push(fallbackSrc);
  }
  return list;
}

export function MediaImage({
  src,
  fallbackSrc,
  alt,
  className = '',
  fallbackText,
  priority = false,
}: MediaImageProps) {
  const candidates = useMemo(() => buildCandidates(src, fallbackSrc), [src, fallbackSrc]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [src, fallbackSrc]);

  const activeSrc = candidates[attempt];

  if (!activeSrc) {
    const initials = (fallbackText || alt || 'ZS')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');

    return (
      <div
        className={`flex flex-col items-center justify-center bg-elevated text-muted select-none ${className}`}
        aria-label={alt}
      >
        <Film className="w-6 h-6 mb-1.5 text-accent/70" />
        {initials && (
          <span className="font-display text-xs font-semibold tracking-wider text-secondary">
            {initials}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      onError={() => setAttempt((prev) => prev + 1)}
      className={className}
    />
  );
}
