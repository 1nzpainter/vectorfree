import { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Star, X, ExternalLink, Loader2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface ReviewRewardProps {
  /** Waiting card — review tab is open, user hasn't confirmed yet. */
  pending: boolean;
  /** Celebration card — user confirmed, confetti fires. */
  open: boolean;
  /** Called when user clicks "I've left my review". Should credit tokens then set open=true. */
  onConfirm: () => Promise<void>;
  /** Called when user dismisses the celebration card. */
  onClose: () => void;
  /** Google review URL so the waiting card can re-open the tab if needed. */
  reviewUrl?: string;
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

export function ReviewReward({ pending, open, onConfirm, onClose, reviewUrl }: ReviewRewardProps) {
  const firedRef = useRef(false);
  const [confirming, setConfirming] = useState(false);

  // Fire confetti once when celebration card opens
  useEffect(() => {
    if (!open || firedRef.current) return;
    firedRef.current = true;
    fireConfetti();
  }, [open]);

  useEffect(() => {
    if (!open) firedRef.current = false;
  }, [open]);

  async function handleConfirm() {
    setConfirming(true);
    try {
      await onConfirm();
    } finally {
      setConfirming(false);
    }
  }

  return (
    <>
      {/* ── Waiting card (shown while review tab is open) ─────────────────── */}
      <AnimatePresence>
        {pending && !open && (
          <motion.div
            className="fixed bottom-4 inset-x-4 md:inset-x-auto md:right-4 md:left-auto md:w-80 z-50 bg-card border border-border shadow-2xl rounded-xl p-4 space-y-3"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
                <Star className="w-4 h-4 text-primary fill-primary flex-shrink-0" />
                Leave your Google review
              </div>
            </div>

            <p className="text-sm text-muted-foreground leading-relaxed">
              We've opened Google Reviews in a new tab. Once you've left your review, come back here and confirm to claim your <strong className="text-foreground">3 free tokens</strong>.
            </p>

            <div className="flex flex-col gap-2">
              <button
                onClick={handleConfirm}
                disabled={confirming}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-60 text-primary-foreground font-semibold py-2 text-sm transition-colors"
              >
                {confirming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {confirming ? 'Claiming tokens…' : "I've left my review — claim tokens"}
              </button>

              {reviewUrl && (
                <button
                  onClick={() => window.open(reviewUrl, '_blank', 'noopener')}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-border hover:bg-muted/40 text-muted-foreground text-xs py-1.5 transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  Re-open Google Reviews
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Celebration card (after confirm) ──────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
            />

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
                    Thanks for the review. Your tokens have been added and are ready to use.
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
    </>
  );
}
