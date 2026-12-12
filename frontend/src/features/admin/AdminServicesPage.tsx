import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError, errorMessage } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/ui/Button';
import { SectionHeading } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Checkbox, SelectField, TextAreaField, TextField } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useSalon } from '@/features/salon/useSalon';
import { formatDuration, formatMoney } from '@/lib/format';
import { minorToInput, parseMoneyToMinor } from '@/lib/money';
import type { Category, Service, ServiceInput } from '@/types/api';

const slug = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and single hyphens');

const schema = z.object({
  name: z.string().trim().min(1, 'Required').max(120),
  slug,
  description: z.string().max(2000),
  category_id: z.string(),
  price: z.string().refine((v) => parseMoneyToMinor(v) !== null, 'Enter a valid amount, e.g. 12000 or 12000.50'),
  duration_minutes: z.coerce.number().int().min(5, 'At least 5 minutes').max(600, 'At most 600 minutes').multipleOf(5, 'Use 5-minute steps'),
  buffer_minutes: z.coerce.number().int().min(0).max(240).multipleOf(5, 'Use 5-minute steps'),
  sort_order: z.coerce.number().int().min(-1000).max(1000),
  is_active: z.boolean(),
});
type Values = z.infer<typeof schema>;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
}

function ServiceForm({
  service,
  categories,
  currency,
  onClose,
}: {
  service: Service | null;
  categories: Category[];
  currency: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: service
      ? {
          name: service.name,
          slug: service.slug,
          description: service.description,
          category_id: service.category?.id ?? '',
          price: minorToInput(service.price_minor),
          duration_minutes: service.duration_minutes,
          buffer_minutes: service.buffer_minutes,
          sort_order: 0,
          is_active: service.is_active,
        }
      : { name: '', slug: '', description: '', category_id: '', price: '', duration_minutes: 60, buffer_minutes: 0, sort_order: 0, is_active: true },
  });
  const save = useMutation({
    mutationFn: (v: Values) => {
      const payload: ServiceInput = {
        name: v.name,
        slug: v.slug,
        description: v.description,
        category_id: v.category_id || null,
        price_minor: parseMoneyToMinor(v.price) ?? 0,
        duration_minutes: v.duration_minutes,
        buffer_minutes: v.buffer_minutes,
        is_active: v.is_active,
        sort_order: v.sort_order,
      };
      if (service) {
        const { sort_order: _ignored, ...rest } = payload;
        return adminApi.updateService(service.id, rest);
      }
      return adminApi.createService(payload);
    },
    onSuccess: () => {
      notify(service ? 'Service updated.' : 'Service created.');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'services'] });
      void queryClient.invalidateQueries({ queryKey: ['public'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, message] of Object.entries(err.fieldErrors)) {
          const key = field === 'price_minor' ? 'price' : field;
          if (key in schema.shape) form.setError(key as keyof Values, { message });
        }
      }
    },
  });
  const errors = form.formState.errors;

  return (
    <Dialog
      open
      onClose={onClose}
      title={service ? 'Edit service' : 'New service'}
      description="Changes never alter past bookings: each booking keeps the name, price and duration it was made with."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>
            Save service
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <TextField
          label="Name"
          required
          error={errors.name?.message}
          {...form.register('name', {
            onChange: (e) => {
              if (!service && !form.formState.dirtyFields.slug) form.setValue('slug', slugify(e.target.value));
            },
          })}
        />
        <TextField label="URL slug" required error={errors.slug?.message} {...form.register('slug')} />
        <SelectField label="Category" {...form.register('category_id')}>
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <TextField label={`Price (${currency})`} required inputMode="decimal" error={errors.price?.message} {...form.register('price')} />
        <TextField label="Duration (minutes)" type="number" min={5} max={600} step={5} required error={errors.duration_minutes?.message} {...form.register('duration_minutes')} />
        <TextField
          label="Buffer after (minutes)"
          type="number"
          min={0}
          max={240}
          step={5}
          hint="Preparation or cleaning time blocked after the service"
          error={errors.buffer_minutes?.message}
          {...form.register('buffer_minutes')}
        />
        <TextAreaField label="Description" wrapperClassName="sm:col-span-2" maxLength={2000} {...form.register('description')} />
        <Checkbox
          className="sm:col-span-2"
          label="Active"
          description="Inactive services are hidden from online booking but kept for history."
          {...form.register('is_active')}
        />
        {save.isError ? (
          <InlineAlert tone="error" className="sm:col-span-2">
            {errorMessage(save.error)}
          </InlineAlert>
        ) : null}
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}

function CategoryDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () => adminApi.createCategory({ name: name.trim(), slug: slugify(name), sort_order: 0 }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'categories'] });
      void queryClient.invalidateQueries({ queryKey: ['public', 'categories'] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="New category"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!name.trim()} loading={create.isPending} onClick={() => create.mutate()}>
            Add category
          </Button>
        </>
      }
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      {create.isError ? (
        <InlineAlert tone="error" className="mt-3">
          {errorMessage(create.error)}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

export function AdminServicesPage() {
  const salon = useSalon();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const services = useQuery({ queryKey: ['admin', 'services'], queryFn: () => adminApi.services({ page_size: 100 }) });
  const categories = useQuery({ queryKey: ['admin', 'categories'], queryFn: adminApi.categories });
  const currency = salon.data?.currency ?? 'KZT';

  return (
    <div className="space-y-6">
      <SectionHeading
        as="h1"
        eyebrow="Catalogue"
        title="Services"
        action={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setAddingCategory(true)}>
              New category
            </Button>
            <Button onClick={() => setEditing('new')} icon={<Icon name="plus" size={16} />}>
              New service
            </Button>
          </div>
        }
      />
      {services.isPending ? (
        <LoadingState />
      ) : services.isError ? (
        <ErrorState error={services.error} onRetry={() => services.refetch()} />
      ) : services.data.items.length === 0 ? (
        <EmptyState title="No services yet" action={<Button onClick={() => setEditing('new')}>Create the first service</Button>} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand bg-white/60">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <caption className="sr-only">Services</caption>
            <thead className="border-b border-sand text-[12px] uppercase tracking-wider text-taupe">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Service</th>
                <th scope="col" className="px-4 py-3 font-medium">Category</th>
                <th scope="col" className="px-4 py-3 font-medium">Price</th>
                <th scope="col" className="px-4 py-3 font-medium">Duration</th>
                <th scope="col" className="px-4 py-3 font-medium">Specialists</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand">
              {services.data.items.map((s) => (
                <tr key={s.id} className={s.is_active ? '' : 'text-taupe'}>
                  <td className="px-4 py-3 font-medium text-ink">{s.name}</td>
                  <td className="px-4 py-3">{s.category?.name ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatMoney(s.price_minor, s.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {formatDuration(s.duration_minutes)}
                    {s.buffer_minutes ? <span className="text-taupe"> + {s.buffer_minutes} min buffer</span> : null}
                  </td>
                  <td className="px-4 py-3">{s.specialist_ids.length}</td>
                  <td className="px-4 py-3">{s.is_active ? 'Active' : 'Inactive'}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s)} icon={<Icon name="edit" size={15} />}>
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? (
        <ServiceForm
          service={editing === 'new' ? null : editing}
          categories={categories.data ?? []}
          currency={currency}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {addingCategory ? <CategoryDialog onClose={() => setAddingCategory(false)} /> : null}
    </div>
  );
}
