import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { errorMessage } from '@/api/client';
import { authApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { safeNext } from '@/lib/validation';

import { homePathFor, useAuth } from './AuthContext';

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const { user, setSession, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });
  const login = useMutation({
    mutationFn: (values: FormValues) => authApi.login(values.email, values.password),
    onSuccess: (session) => {
      setSession(session);
      navigate(next ?? homePathFor(session.user.role), { replace: true });
    },
  });

  if (user && !login.isPending) return <Navigate to={next ?? homePathFor(user.role)} replace />;

  return (
    <div className="container-page flex justify-center py-16 sm:py-24">
      <Card className="w-full max-w-md p-8 sm:p-10">
        <p className="eyebrow">Welcome back</p>
        <h1 className="mt-2 text-4xl">Sign in</h1>
        <p className="mt-2 text-sm text-taupe">Customers, specialists and salon staff sign in here.</p>
        {sessionExpired ? (
          <InlineAlert tone="warning" className="mt-6">
            Your session has expired. Please sign in again.
          </InlineAlert>
        ) : null}
        <form className="mt-8 space-y-5" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            required
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            error={form.formState.errors.password?.message}
            {...form.register('password')}
          />
          {login.isError ? <InlineAlert tone="error">{errorMessage(login.error)}</InlineAlert> : null}
          <Button type="submit" className="w-full" loading={login.isPending}>
            Sign in
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-taupe">
          New here?{' '}
          <Link to={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-gold-deep hover:underline">
            Create an account
          </Link>
        </p>
      </Card>
    </div>
  );
}
