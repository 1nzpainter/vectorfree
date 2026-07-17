import { SignIn } from '@clerk/react';
import { Link } from 'wouter';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 gap-6">
      <Link href={`${basePath}/`} className="flex flex-col items-center gap-3 hover:opacity-90 transition-opacity">
        <img src="/logo.svg" alt="VectorFree" className="w-16 h-16" />
        <span className="text-xl font-bold text-foreground tracking-tight">VectorFree</span>
      </Link>
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      />
    </div>
  );
}
