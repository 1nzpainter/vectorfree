import { useEffect, useRef, useState, type RefObject } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Coins } from 'lucide-react';

interface TokenSpentBurstProps {
  /** Ref to the token balance pill — the animation originates from it. */
  anchorRef: RefObject<HTMLElement | null>;
}

export function TokenSpentBurst({ anchorRef }: TokenSpentBurstProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (anchorRef.current) {
      const r = anchorRef.current.getBoundingClientRect();
      setPos({ x: r.left + r.width / 2, y: r.top });
    }
    // Give the exit animation time to complete before React removes the element
    const t = setTimeout(() => setVisible(false), 650);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pos) return null;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          style={{
            position: 'fixed',
            left: pos.x,
            top: pos.y,
            zIndex: 9999,
            pointerEvents: 'none',
            translateX: '-50%',
          }}
          initial={{ opacity: 1, y: 0, scale: 1 }}
          animate={{ opacity: 0, y: -52, scale: 0.85 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex items-center gap-1 bg-primary text-primary-foreground rounded-full px-2.5 py-1 text-sm font-bold shadow-lg whitespace-nowrap select-none">
            <Coins className="w-3.5 h-3.5" />
            −1
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
