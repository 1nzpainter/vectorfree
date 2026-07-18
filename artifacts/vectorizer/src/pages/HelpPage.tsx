import { useEffect, useRef } from 'react';
import { useAuth, UserButton } from '@clerk/react';
import { ShoppingBag } from 'lucide-react';
import { PurchaseHistory } from '@/components/PurchaseHistory';
import { useLocation, Link } from 'wouter';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Loader2, MessageCircle, Send, ArrowLeft } from 'lucide-react';
import { LogoTracer } from '@/components/logo-tracer';
import { Button } from '@/components/ui/button';
import { Seo } from '@/components/seo';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

const contactSchema = z.object({
  subject: z.string().min(1, 'Subject is required').max(200, 'Subject is too long'),
  message: z.string().min(1, 'Message is required').max(5000, 'Message is too long'),
});

type ContactFormValues = z.infer<typeof contactSchema>;

declare global {
  interface Window {
    BrevoConversationsID?: string;
    BrevoConversations?: (...args: any[]) => void;
  }
}

export function HelpPage() {
  const { isSignedIn, isLoaded } = useAuth();
  const [, setLocation] = useLocation();
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Redirect unauthenticated users
  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      setLocation('/sign-in');
    }
  }, [isLoaded, isSignedIn, setLocation]);

  // Inject Brevo Conversations widget
  useEffect(() => {
    const conversationsId = import.meta.env.VITE_BREVO_CONVERSATIONS_ID;
    if (!conversationsId) return;

    // Avoid double-injection
    if (document.getElementById('brevo-conversations-script')) return;

    window.BrevoConversationsID = conversationsId;
    window.BrevoConversations = function (...args: any[]) {
      // @ts-ignore
      (window.BrevoConversations.q = window.BrevoConversations.q || []).push(args);
    };

    const script = document.createElement('script');
    script.id = 'brevo-conversations-script';
    script.async = true;
    script.src = 'https://conversations-widget.brevo.com/brevo-conversations.js';
    document.head.appendChild(script);

    return () => {
      // Leave widget loaded for session — removing causes flicker on re-render
    };
  }, []);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(contactSchema),
  });

  const onSubmit = async (values: ContactFormValues) => {
    try {
      const res = await fetch(`${basePath}/api/help/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to send message. Please try again.');
        return;
      }
      toast.success("Message sent! We\u2019ll get back to you soon.");
      reset();
    } catch {
      toast.error('Network error. Please check your connection and try again.');
    }
  };

  if (!isLoaded || !isSignedIn) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <Seo
        title="Help — VectorFree"
        description="Get help with VectorFree. Chat with us or send a message."
        noindex
      />

      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/90 backdrop-blur-sm">
        <div className="flex h-14 items-center justify-between px-4 md:px-8 max-w-5xl mx-auto w-full">
          <div className="flex items-center gap-2.5">
            <Link href={`${basePath}/`} className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
              <LogoTracer className="w-7 h-7" alt="" />
              <span className="font-semibold text-foreground">VectorFree</span>
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <Link href={`${basePath}/`} className="text-sm text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Link>
            <UserButton>
              <UserButton.UserProfilePage
                label="Purchases"
                url="purchases"
                labelIcon={<ShoppingBag className="w-4 h-4" />}
              >
                <PurchaseHistory />
              </UserButton.UserProfilePage>
            </UserButton>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-10 space-y-10">
        <div>
          <h1 className="text-3xl font-bold text-foreground mb-2">Help & Support</h1>
          <p className="text-muted-foreground">
            Get instant answers from our AI Helper, or send us a message.
          </p>
        </div>

        {/* AI Helper */}
        <section className="rounded-xl border border-border/60 bg-card p-6 space-y-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">AI Helper</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Get instant answers about vectorization, file formats, tokens, and more.
          </p>
          {import.meta.env.VITE_BREVO_CONVERSATIONS_ID ? (
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              onClick={() => {
                if (typeof window.BrevoConversations === 'function') {
                  window.BrevoConversations('openChat', true);
                }
              }}
            >
              <MessageCircle className="w-4 h-4" />
              Open AI Helper
            </Button>
          ) : (
            <p className="text-xs text-amber-400/80 bg-amber-400/10 border border-amber-400/20 rounded-md px-3 py-2">
              AI Helper is not configured — contact us via the form below.
            </p>
          )}
        </section>

        {/* Contact Form */}
        <section className="rounded-xl border border-border/60 bg-card p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Send className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">Send us a message</h2>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="subject" className="text-sm font-medium text-foreground">
                Subject
              </label>
              <input
                id="subject"
                type="text"
                placeholder="What do you need help with?"
                {...register('subject')}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-colors"
              />
              {errors.subject && (
                <p className="text-xs text-destructive">{errors.subject.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="message" className="text-sm font-medium text-foreground">
                Message
              </label>
              <textarea
                id="message"
                rows={6}
                placeholder="Describe your issue or question in detail…"
                {...register('message')}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-colors resize-y"
              />
              {errors.message && (
                <p className="text-xs text-destructive">{errors.message.message}</p>
              )}
            </div>

            <Button type="submit" disabled={isSubmitting} className="w-full gap-2">
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Send Message
                </>
              )}
            </Button>
          </form>
        </section>
      </main>
    </>
  );
}
