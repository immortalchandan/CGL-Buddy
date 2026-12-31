import { useEffect, useRef, useState } from 'react';
import { Bookmark, Heart, Star } from 'lucide-react';
import { hapticTap } from '@/lib/appRefresh';

export interface LiquidHeartProps {
  active: boolean;
  onToggle: () => void;
  variant?: 'star' | 'heart' | 'bookmark';
  label?: string;
  ariaLabel?: string;
  title?: string;
  activeColor?: string;
  activeBg?: string;
  activeBorder?: string;
  className?: string;
  iconClassName?: string;
}

const BURST_ANGLES = [0, 60, 120, 180, 240, 300];

/**
 * Fluid elastic favorite/star/bookmark button with press compression,
 * liquid fill pop, 6-dot radial burst, spring settle, and subtle haptic detent.
 */
export function LiquidHeart({
  active,
  onToggle,
  variant = 'star',
  label,
  ariaLabel,
  title,
  activeColor = 'var(--warning)',
  activeBg = 'var(--warning-bg)',
  activeBorder = 'var(--warning)',
  className = '',
  iconClassName = 'h-3.5 w-3.5',
}: LiquidHeartProps) {
  const [bursting, setBursting] = useState(false);
  const timerRef = useRef<number | null>(null);
  const Icon = variant === 'heart' ? Heart : variant === 'bookmark' ? Bookmark : Star;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = () => {
    const nextActive = !active;
    hapticTap(nextActive ? 10 : 6);
    if (nextActive) {
      setBursting(false);
      requestAnimationFrame(() => {
        setBursting(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setBursting(false), 520);
      });
    } else {
      setBursting(false);
    }
    onToggle();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-burst={bursting ? '1' : '0'}
      aria-label={ariaLabel ?? (active ? `Remove ${variant}` : `Add ${variant}`)}
      aria-pressed={active}
      title={title}
      className={`liquid-heart inline-flex items-center justify-center gap-1 ${className}`}
      style={{
        color: active ? activeColor : undefined,
        backgroundColor: active ? activeBg : undefined,
        borderColor: active ? activeBorder : undefined,
      }}
    >
      <span className="relative inline-flex items-center justify-center" aria-hidden="true">
        <span className="liquid-heart-ring" />
        {BURST_ANGLES.map((deg) => (
          <span
            key={deg}
            className="liquid-heart-dot"
            style={{ ['--dot-a' as string]: `${deg}deg` }}
          />
        ))}
        <Icon
          className={`liquid-heart-icon ${iconClassName}`}
          fill={active ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}
