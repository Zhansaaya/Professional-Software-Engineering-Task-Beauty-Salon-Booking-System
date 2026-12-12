import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /[^A-Za-z]/.test(v), 'Mix letters with numbers or symbols');

export const contactSchema = z.object({
  name: z.string().trim().min(1, 'Please enter your name').max(120, 'Name is too long'),
  email: z.string().trim().min(1, 'Please enter your email').email('Enter a valid email address'),
  phone: z
    .string()
    .trim()
    .min(5, 'Please enter a phone number')
    .max(32, 'Phone number is too long')
    .regex(/^[0-9+()\-\s]+$/, 'Use digits, spaces, +, - or brackets'),
  notes: z.string().max(500, 'Please keep notes under 500 characters'),
});

/** Only allow same-site relative redirects after login. */
export function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null;
  return next;
}
