import { useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { Star, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface ReviewRewardProps {
  /** True while the user is on the Google review tab — we're waiting for them to come back. */
  pending: boolean;
  /** True when the celebration card should be shown. */
  open: boolean;
  /** Called when the tab becomes visible again (pending → open). */
  onReturn: () => void;
  /** Called when the user dismisses the celebration card. */
  onClose: () => void;
}

function fireConfetti() {
  confetti({
    particleCount: 120,
    spread: 80,
    origin: { y: 0.55 },
    colors: ['#f97316', '#fb923c', '#fdba74', '#ffffff', '#fbbf24'],
    scalar: 1.1,
  });
  setTimeout(() => {
    confetti({
      particleCount: 80,
      spread: 100,
      origin: { x: 0.2, y: 0.6 },
      colors: ['#f97316', '#fbbf24', '#ffffff'],
      angle: 60,
    });
    confetti({
      particleCount: 80,
      spread: 100,
      origin: { x: 0.8, y: 0.6 },
      colors: ['#f97316', '#fbbf24', '#ffffff'],
      angle: 120,
    });
  }, 250);
}

export function ReviewReward({ pending, open, onReturn, onClose }: ReviewRewardProps) {
  const firedRef = useRef(false);

  // Listen for the user switching back to this tab
  useEffect(() => {
    if (!pending) return;

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        onReturn();
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [pending, onReturn]);

  // Fire confetti exactly once when the card opens
  useEffect(() => {
    if (!open || firedRef.current) return;
    firedRef.current = true;
    fireConfetti();
  }, [open]);

  useEffect(() => {
    if (!open) firedRef.current = false;
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          {/* Card */}
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
            initial={{ opacity: 0, scale: 0.85, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 22 }}
          >
            <div className="pointer-events-auto relative bg-card border border-border shadow-2xl rounded-2xl p-8 max-w-sm w-full text-center space-y-4">
              <button
                onClick={onClose}
                className="absolute top-3 right-3 text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex justify-center">
                <div className="w-16 h-16 rounded-full bg-primary/15 flex items-center justify-center">
                  <Star className="w-8 h-8 text-primary fill-primary" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-2xl font-bold text-foreground">You earned 3 tokens!</h2>
                <p className="text-muted-foreground text-sm">
                  Thanks for leaving a review. Your 3 free tokens have been added and are ready to use.
                </p>
              </div>

              <div className="inline-flex items-center gap-2 bg-primary/10 border border-primary/20 rounded-full px-4 py-2">
                <span className="text-2xl font-bold text-primary">+3</span>
                <span className="text-sm font-medium text-foreground">free tokens</span>
              </div>

              <button
                onClick={onClose}
                className="w-full rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-2.5 transition-colors text-sm"
              >
                Start converting →
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
