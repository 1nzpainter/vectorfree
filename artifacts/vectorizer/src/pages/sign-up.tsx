import { SignUp } from '@clerk/react';
import { Link } from 'wouter';
import { LogoTracer } from '@/components/logo-tracer';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 gap-6">
      <Link href={`${basePath}/`} className="flex flex-col items-center gap-3 hover:opacity-90 transition-opacity">
        <LogoTracer className="w-16 h-16" />
        <span className="text-xl font-bold text-foreground tracking-tight">VectorFree</span>
      </Link>
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
      />
    </div>
  );
}
