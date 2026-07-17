import { useId } from 'react';

interface Props {
  className?: string;
  alt?: string;
}

/**
 * Renders the VectorFree logo with a small glowing white pixel continuously
 * tracing the rounded-rectangle border. Drop-in replacement for
 * <img src="/logo.svg" className="..." />.
 */
export function LogoTracer({ className, alt = 'VectorFree' }: Props) {
  const raw = useId();
  // useId returns strings like ":r0:" — strip non-alphanumeric for valid SVG IDs
  const uid = raw.replace(/[^a-zA-Z0-9]/g, '');
  const pathId  = `lb-${uid}`;
  const filterId = `lg-${uid}`;

  return (
    <div className={`relative inline-flex shrink-0 ${className ?? ''}`}>
      <img src="/logo.svg" alt={alt} className="w-full h-full" />

      {/* SVG overlay — viewBox matches logo's 1024×1016 canvas */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 1024 1016"
        xmlns="http://www.w3.org/2000/svg"
        style={{ overflow: 'visible' }}
      >
        <defs>
          {/* Glow: blur copy behind the crisp dot */}
          <filter id={filterId} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="22" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* The rounded-rect border path — matches logo's rx=200 on 1024×1016 */}
          <path
            id={pathId}
            d="M 200,0 H 824 Q 1024,0 1024,200 V 816 Q 1024,1016 824,1016 H 200 Q 0,1016 0,816 V 200 Q 0,0 200,0 Z"
          />
        </defs>

        <circle r="18" fill="white" opacity="0.95" filter={`url(#${filterId})`}>
          <animateMotion dur="5s" repeatCount="indefinite">
            <mpath href={`#${pathId}`} />
          </animateMotion>
        </circle>
      </svg>
    </div>
  );
}
