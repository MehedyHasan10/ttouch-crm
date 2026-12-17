'use client';

import * as React from 'react';
import { z } from 'zod';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

/** Mirrors the API rule: 10–72 characters with letters and numbers. */
export const passwordRule = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(72, 'Password must be at most 72 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must contain letters and numbers');

export const PASSWORD_HINT = 'At least 10 characters, with letters and numbers.';

/** Text input with a show/hide toggle. */
export function PasswordInput({ className, ...props }: React.ComponentProps<'input'>) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className={cn('pr-9', className)} />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setVisible((v) => !v)}
        className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

const LEVELS = [
  { label: 'Too weak', className: 'bg-destructive' },
  { label: 'Weak', className: 'bg-destructive' },
  { label: 'Fair', className: 'bg-warning' },
  { label: 'Good', className: 'bg-success' },
  { label: 'Strong', className: 'bg-success' },
];

function score(password: string): number {
  if (!password) return 0;
  const meetsRule = password.length >= 10 && /[A-Za-z]/.test(password) && /\d/.test(password);
  if (!meetsRule) return password.length >= 6 ? 1 : 0;
  let s = 2;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) s++;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 14) s++;
  return Math.min(s, 4);
}

/** Strength meter plus the two hard requirements. */
export function PasswordStrength({ password }: { password: string }) {
  const s = score(password);
  const level = LEVELS[s];
  const rules = [
    { ok: password.length >= 10, text: '10+ characters' },
    { ok: /[A-Za-z]/.test(password) && /\d/.test(password), text: 'Letters and numbers' },
  ];
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1">
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cn('h-1 flex-1 rounded-full', password && i <= Math.max(s, 1) ? level.className : 'bg-muted')} />
          ))}
        </div>
        {password && <span className="text-muted-foreground w-14 text-right text-xs">{level.label}</span>}
      </div>
      <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
        {rules.map((r) => (
          <li key={r.text} className={cn('flex items-center gap-1', r.ok && 'text-success')}>
            {r.ok ? <Check className="size-3" /> : <X className="size-3" />}
            {r.text}
          </li>
        ))}
        <li>Mixed case or a symbol makes it stronger</li>
      </ul>
    </div>
  );
}
