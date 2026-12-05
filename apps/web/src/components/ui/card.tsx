import { cn } from '@/lib/utils';
import type { HTMLAttributes } from 'react';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-[var(--radius-xl)] border bg-[var(--color-card)] p-5 shadow-sm', className)}
      {...props}
    />
  );
}
