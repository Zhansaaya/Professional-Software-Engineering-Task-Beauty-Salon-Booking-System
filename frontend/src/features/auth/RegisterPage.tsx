import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { ApiError, errorMessage } from '@/api/client';
import { authApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { passwordSchema, safeNext } from '@/lib/validation';

import { homePathFor, useAuth } from './AuthContext';


const schema = z
  .object({
    full_name: z.string().trim().min(1, 'Enter your name').max(120),
    email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address'),
    phone: z
      .string()
      .trim()
      .max(32)
      .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, +, - or brackets'),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

type FormValues = z.infer<typeof schema>;

export function RegisterPage() {
  const { user, setSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { full_name: '', email: '', phone: '', password: '', confirm: '' },
  });

  const register = useMutation({
    mutationFn: (v: FormValues) =>
      authApi.register({ email: v.email, password: v.password, full_name: v.full_name, phone: v.phone || null }),
    onSuccess: (session) => {
      setSession(session);
      navigate(next ?? homePathFor(session.user.role), { replace: true });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, message] of Object.entries(err.fieldErrors)) {
          if (field in form.getValues()) form.setError(field as keyof FormValues, { message });
        }
      }
    },
  });

  if (user && !register.isPending) return <Navigate to={homePathFor(user.role)} replace />;
  const errors = form.formState.errors;

  return (
    <div className="container-page flex justify-center py-16 sm:py-24">
      <Card className="w-full max-w-lg p-8 sm:p-10">
        <p className="eyebrow">Join us</p>
        <h1 className="mt-2 text-4xl">Create an account</h1>
        <p className="mt-2 text-sm text-taupe">Keep all your appointments in one place and book faster next time.</p>
        <form className="mt-8 grid gap-5 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((v) => register.mutate(v))}>
          <TextField
            label="Full name"
            autoComplete="name"
            required
            wrapperClassName="sm:col-span-2"
            error={errors.full_name?.message}
            {...form.register('full_name')}
          />
          <TextField label="Email" type="email" autoComplete="email" required error={errors.email?.message} {...form.register('email')} />
          <TextField label="Phone" type="tel" autoComplete="tel" error={errors.phone?.message} {...form.register('phone')} />
          <TextField
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            hint="At least 10 characters, letters and numbers"
            error={errors.password?.message}
            {...form.register('password')}
          />
          <TextField
            label="Repeat password"
            type="password"
            autoComplete="new-password"
            required
            error={errors.confirm?.message}
            {...form.register('confirm')}
          />
          {register.isError ? (
            <InlineAlert tone="error" className="sm:col-span-2">
              {errorMessage(register.error)}
            </InlineAlert>
          ) : null}
          <Button type="submit" className="sm:col-span-2" loading={register.isPending}>
            Create account
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-taupe">
          Already registered?{' '}
          <Link to="/login" className="font-medium text-gold-deep hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
