// Small paintings for the app. All decorative: aria-hidden, no titles, never tappable.
// Edges are roughened with an SVG turbulence filter so shapes read as brushed, not drawn.

/** A low sun in mist, after the sun over the harbour in Monet's Le Havre. The brand mark. */
export function SunMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <filter id="sun-rough" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="3" />
        </filter>
        <radialGradient id="sun-glow">
          <stop offset="0" stopColor="#e9895f" stopOpacity="0.55" />
          <stop offset="1" stopColor="#e9895f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="18" r="17" fill="url(#sun-glow)" />
      <g filter="url(#sun-rough)">
        <circle cx="20" cy="18" r="8.5" fill="#d0532f" />
        <path d="M7 29.5c5-1.4 9-1.2 13-.4s9 1.2 13-.3" stroke="#d0532f" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.8" />
        <path d="M11 34c4-.9 7-.6 9.5 0s5.5.7 8.5-.3" stroke="#7892b2" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.85" />
      </g>
    </svg>
  );
}

/**
 * An original still life: a drape, a bowl, an apple, a pear and a lemon on a cloth, in the
 * manner of the post-impressionist kitchen table. It fades into the paper at its edges, like
 * a sketch in a notebook. Sized by its container's width.
 */
export function StillLife({ className = "w-full" }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" focusable="false" className={className}>
      <defs>
        {/* Rough edges, then short brush streaks laid over each shape. */}
        <filter id="still-paint" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="5" result="shape" />
          <feTurbulence type="fractalNoise" baseFrequency="0.09 0.5" numOctaves="2" seed="11" result="streaks" />
          <feColorMatrix
            in="streaks"
            values="0 0 0 0 0.12  0 0 0 0 0.1  0 0 0 0 0.16  0 0 0 0.8 -0.36"
            result="dark"
          />
          <feComposite in="dark" in2="shape" operator="in" result="darkIn" />
          <feColorMatrix
            in="streaks"
            values="0 0 0 0 1  0 0 0 0 0.98  0 0 0 0 0.92  0 0 -0.8 0 0.3"
            result="light"
          />
          <feComposite in="light" in2="shape" operator="in" result="lightIn" />
          <feMerge>
            <feMergeNode in="shape" />
            <feMergeNode in="darkIn" />
            <feMergeNode in="lightIn" />
          </feMerge>
        </filter>
        <filter id="still-wash" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="2" seed="3" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="22" />
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <radialGradient id="still-fade" cx="0.5" cy="0.55" r="0.62">
          <stop offset="0.55" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
        <mask id="still-mask">
          <rect width="320" height="180" fill="url(#still-fade)" />
        </mask>
        <radialGradient id="still-apple" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#f2a24e" />
          <stop offset="0.45" stopColor="#d0532f" />
          <stop offset="1" stopColor="#7e2c1d" />
        </radialGradient>
        <radialGradient id="still-pear" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#e7d77e" />
          <stop offset="0.55" stopColor="#9db35a" />
          <stop offset="1" stopColor="#3f6f50" />
        </radialGradient>
        <radialGradient id="still-lemon" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fbe9a6" />
          <stop offset="0.6" stopColor="#e0b965" />
          <stop offset="1" stopColor="#a9761f" />
        </radialGradient>
        <linearGradient id="still-bowl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6f3ec" />
          <stop offset="1" stopColor="#9fb0c8" />
        </linearGradient>
      </defs>

      <g mask="url(#still-mask)">
        {/* Warm wall, ochre table, and a blue-grey drape falling on the left */}
        <g filter="url(#still-wash)">
          <path d="M-20 -20h360v120H-20z" fill="#c8a57a" opacity="0.32" />
          <path d="M-20 96c60-8 130-10 200-5s110 6 160 1v110H-20z" fill="#d4ad69" opacity="0.5" />
          <path d="M6 -10c18 30 10 60 22 90s30 40 20 70l-40 10z" fill="#8fa3c2" opacity="0.55" />
          <path d="M40 -10c-6 30 8 52 4 80s-16 40-8 60" stroke="#c2d0e0" strokeWidth="10" fill="none" opacity="0.7" />
        </g>

        <g filter="url(#still-paint)">
          {/* Cloth: white folds with blue shadows */}
          <path
            d="M20 112c20-10 46-14 70-10s40 2 56-6 40-6 58 2 34 16 58 10 40-4 46 2l-6 56c-30 6-70 4-100 0s-60-4-90 0-56 4-82-2z"
            fill="#f8f4eb"
          />
          <path d="M62 126c18-4 34-2 48 4s30 8 46 2" stroke="#9db3cb" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.75" />
          <path d="M150 150c22-6 44-6 62 0s34 6 52-2" stroke="#9db3cb" strokeWidth="6" fill="none" strokeLinecap="round" opacity="0.6" />
          <path d="M32 158c16 2 30 0 42-6" stroke="#aebbd0" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.65" />

          {/* Bowl with two green apples */}
          <ellipse cx="198" cy="86" rx="46" ry="10" fill="#6f7f9c" opacity="0.45" />
          <circle cx="184" cy="74" r="15" fill="url(#still-pear)" />
          <circle cx="210" cy="72" r="14" fill="url(#still-pear)" />
          <path d="M152 82c4 18 22 28 46 28s42-10 46-28c-14 6-30 8-46 8s-32-2-46-8z" fill="url(#still-bowl)" />
          <path d="M152 82c14 6 30 8 46 8s32-2 46-8" stroke="#5c7697" strokeWidth="2" fill="none" opacity="0.6" />

          {/* Pear */}
          <path d="M98 74c-6 8-4 16-10 24s-10 20 2 28 32 6 38-6-4-22-10-28-6-18-12-20-6 0-8 2z" fill="url(#still-pear)" />
          <path d="M106 72c1-6 4-10 8-12" stroke="#5a4325" strokeWidth="2.2" strokeLinecap="round" fill="none" />

          {/* Apples and a lemon */}
          <circle cx="148" cy="124" r="19" fill="url(#still-apple)" />
          <path d="M148 106c0-4 2-7 5-9" stroke="#5a4325" strokeWidth="2" strokeLinecap="round" fill="none" />
          <ellipse cx="228" cy="132" rx="20" ry="14" fill="url(#still-lemon)" transform="rotate(-12 228 132)" />
          <circle cx="64" cy="136" r="14" fill="url(#still-apple)" />

          {/* Prussian-blue contours, Cézanne's outline */}
          <path d="M130 132c4 10 12 14 20 13" stroke="#344257" strokeWidth="1.6" fill="none" opacity="0.55" strokeLinecap="round" />
          <path d="M88 120c2 8 10 12 20 12" stroke="#344257" strokeWidth="1.4" fill="none" opacity="0.5" strokeLinecap="round" />
          <path d="M210 140c8 5 20 6 30 1" stroke="#654316" strokeWidth="1.4" fill="none" opacity="0.5" strokeLinecap="round" />
          <path d="M52 146c6 5 14 6 22 2" stroke="#344257" strokeWidth="1.3" fill="none" opacity="0.5" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}
