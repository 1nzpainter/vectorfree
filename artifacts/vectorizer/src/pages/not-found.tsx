export default function NotFound() {
  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-foreground">
          404 Not Found
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The requested page could not be found.
        </p>
      </div>
    </div>
  );
}
