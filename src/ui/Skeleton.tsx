export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`paa-skeleton ${className}`} aria-hidden="true" />;
}
