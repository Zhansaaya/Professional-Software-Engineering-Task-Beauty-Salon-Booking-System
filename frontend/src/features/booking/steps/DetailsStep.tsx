import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

import { Button } from '@/components/ui/Button';
import { TextAreaField, TextField } from '@/components/ui/Field';
import { contactSchema } from '@/lib/validation';
import type { Contact } from '@/types/api';

const detailsSchema = contactSchema;

type DetailsValues = z.infer<typeof detailsSchema>;

export function DetailsStep({
  contact,
  notes,
  onSubmit,
}: {
  contact: Contact;
  notes: string;
  onSubmit: (contact: Contact, notes: string) => void;
}) {
  const form = useForm<DetailsValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: { ...contact, notes },
    mode: 'onTouched',
  });
  const errors = form.formState.errors;
  const notesLength = form.watch('notes').length;

  return (
    <form
      noValidate
      className="grid gap-5 sm:grid-cols-2"
      onSubmit={form.handleSubmit((v) => onSubmit({ name: v.name, email: v.email, phone: v.phone }, v.notes))}
    >
      <TextField
        label="Full name"
        autoComplete="name"
        required
        wrapperClassName="sm:col-span-2"
        error={errors.name?.message}
        {...form.register('name')}
      />
      <TextField
        label="Email"
        type="email"
        autoComplete="email"
        required
        hint="We send your confirmation and management link here"
        error={errors.email?.message}
        {...form.register('email')}
      />
      <TextField
        label="Phone"
        type="tel"
        autoComplete="tel"
        required
        hint="Only used if we need to reach you about this visit"
        error={errors.phone?.message}
        {...form.register('phone')}
      />
      <TextAreaField
        label="Notes for your specialist (optional)"
        wrapperClassName="sm:col-span-2"
        maxLength={500}
        hint={`${notesLength}/500 — e.g. allergies, hair length, preferences`}
        error={errors.notes?.message}
        {...form.register('notes')}
      />
      <div className="sm:col-span-2">
        <Button type="submit">Review booking</Button>
      </div>
    </form>
  );
}
