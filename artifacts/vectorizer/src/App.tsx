import { ClerkProvider } from '@clerk/react';
import { dark } from '@clerk/themes';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { Toaster } from '@/components/ui/toaster';
import NotFound from '@/pages/not-found';
import { Home } from '@/pages/home';
import { SignInPage } from '@/pages/sign-in';
import { SignUpPage } from '@/pages/sign-up';
import { BlogPage } from '@/pages/blog';
import { BlogArticlePage } from '@/pages/blog-article';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});

const clerkAppearance = {
  baseTheme: dark,
  variables: {
    colorPrimary: '#ff8d00',
    colorBackground: '#0d0d14',
    colorInputBackground: '#1a1a2e',
    colorInputText: '#ffffff',
    colorText: '#ffffff',
    colorTextSecondary: '#c0c0d8',
    colorNeutral: '#9090b0',
    borderRadius: '0.5rem',
    fontFamily: 'Inter, sans-serif',
  },
  elements: {
    card: 'shadow-2xl',
    formButtonPrimary: 'bg-[#ff8d00] hover:bg-[#e07e00]',
    headerTitle: '!text-white',
    headerSubtitle: '!text-gray-300',
    socialButtonsBlockButton: '!text-white !border-white/20',
    dividerText: '!text-gray-400',
    formFieldLabel: '!text-gray-300',
    footerActionText: '!text-gray-400',
    identityPreviewText: '!text-white',
    badge: '!hidden',
    devBrowser: '!hidden',
  },
};

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Must be rendered inside WouterRouter so useLocation() works. */
function ClerkProviderWithLocation({ children }: { children: React.ReactNode }) {
  const [location, navigate] = useLocation();

  return (
    <ClerkProvider
      publishableKey={publishableKeyFromHost(
        window.location.host,
        import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
      )}
      routerPush={(to) => navigate(to.replace(basePath, '') || '/')}
      routerReplace={(to) => navigate(to.replace(basePath, '') || '/', { replace: true })}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      afterSignOutUrl={`${basePath}/` || '/'}
      proxyUrl={
        import.meta.env.PROD
          ? `${window.location.origin}${basePath}/api/__clerk`
          : undefined
      }
      appearance={clerkAppearance}
      localization={{
        signIn: { start: { title: 'Sign in or Sign up', subtitle: '' } },
      }}
    >
      {children}
    </ClerkProvider>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/blog" component={BlogPage} />
      <Route path="/blog/:slug" component={BlogArticlePage} />
      <Route path="/sign-in" component={SignInPage} />
      <Route path="/sign-in/*" component={SignInPage} />
      <Route path="/sign-up" component={SignUpPage} />
      <Route path="/sign-up/*" component={SignUpPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <HelmetProvider>
      <div className="dark min-h-screen bg-background text-foreground selection:bg-primary/30">
        <WouterRouter base={basePath}>
          <ClerkProviderWithLocation>
            <QueryClientProvider client={queryClient}>
              <Router />
              <Toaster />
            </QueryClientProvider>
          </ClerkProviderWithLocation>
        </WouterRouter>
      </div>
    </HelmetProvider>
  );
}

export default App;
