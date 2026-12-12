import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { errorMessage } from '@/api/client';
import { authApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { InlineAlert } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { passwordSchema } from '@/lib/validation';

import { useAuth } from './AuthContext';

const schema = z
  .object({ current: z.string().min(1, 'Enter your current password'), next: passwordSchema, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ChangePasswordCard() {
  const { setSession } = useAuth();
  const { notify } = useToast();
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { current: '', next: '', confirm: '' } });
  const change = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => authApi.changePassword(v.current, v.next),
    onSuccess: (session) => {
      setSession(session);
      form.reset();
      notify('Password changed. Other devices have been signed out.');
    },
  });
  const errors = form.formState.errors;
  return (
    <Card className="p-6">
      <h2 className="text-2xl">Password</h2>
      <form className="mt-5 space-y-4" noValidate onSubmit={form.handleSubmit((v) => change.mutate(v))}>
        <TextField label="Current password" type="password" autoComplete="current-password" error={errors.current?.message} {...form.register('current')} />
        <TextField label="New password" type="password" autoComplete="new-password" error={errors.next?.message} {...form.register('next')} />
        <TextField label="Repeat new password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...form.register('confirm')} />
        {change.isError ? <InlineAlert tone="error">{errorMessage(change.error)}</InlineAlert> : null}
        <Button type="submit" variant="secondary" size="sm" loading={change.isPending}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
