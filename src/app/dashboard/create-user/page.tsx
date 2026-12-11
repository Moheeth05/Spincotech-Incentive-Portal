'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createUser, ApiError } from '@/lib/api';
import { ROLE_LABELS, roleLabel, type CreatableRole } from '@/lib/roles';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import PasswordField from '@/components/PasswordField';
import { buttonClasses } from '@/components/ui/Button';


const ROLE_OPTIONS: { value: CreatableRole; description: string }[] = [
  { value: 'admin', description: 'Can sign in to the portal dashboard and manage their profile.' },
  { value: 'customer', description: 'Standard portal account.' },
  { value: 'sales', description: 'Sales team member.' },
  { value: 'accounts', description: 'Accounts / finance team member.' },
  { value: 'regionalSalesManager', description: 'Manages sales for a region.' },
  { value: 'nationalRegionManager', description: 'Oversees all regions nationally.' },
];

const EMPTY_FORM = { name: '', email: '', password: '', role: 'admin' as CreatableRole };

const labelCls = 'block text-sm font-medium text-gray-700 mb-1.5';

export default function CreateUserPage() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY_FORM);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('submitting');
    setMessage('');
    try {
      const user = await createUser(form);
      setStatus('success');
      setMessage(`${roleLabel(user.role)} account created for ${user.email}. They can log in now.`);
      setForm({ ...EMPTY_FORM, role: form.role });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.replace('/login');
        return;
      }
      setStatus('error');
      setMessage((err as Error).message);
    }
  }

  return (
    <PageContainer narrow>
      <PageHeader title="Create User" description="Add a new user account and choose its role. It can log in straight away — no email verification needed." />

      <Card className="p-5 sm:p-7 animate-rise">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="sm:max-w-[calc(50%-0.5rem)]">
            <label htmlFor="role" className={labelCls}>
              User Role
            </label>
            <select
              id="role"
              name="role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as CreatableRole })}
              required
              className="w-full rounded-lg border border-gray-300 bg-white text-gray-900 px-3 py-2.5 cursor-pointer focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {ROLE_LABELS[opt.value]}
                </option>
              ))}
            </select>
            <p className="text-sm text-gray-500 mt-1.5 mb-0">
              {ROLE_OPTIONS.find((opt) => opt.value === form.role)?.description}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="name" className={labelCls}>
                Full Name
              </label>
              <Input id="name" name="name" placeholder="Full name" value={form.name} onChange={handleChange} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="email" className={labelCls}>
                Email
              </label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="user@example.com"
                value={form.email}
                onChange={handleChange}
                autoComplete="off"
                required
              />
            </div>
          </div>

          <div className="sm:max-w-[calc(50%-0.5rem)]">
            <label htmlFor="password" className={labelCls}>
              Password
            </label>
            <PasswordField
              id="password"
              name="password"
              placeholder="At least 6 characters"
              className="rounded-lg border border-gray-300 bg-white text-gray-900 placeholder-gray-400 px-3 py-2.5 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors"
              value={form.password}
              onChange={handleChange}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </div>

          {status === 'success' && <p className="success m-0">{message}</p>}
          {status === 'error' && <p className="error m-0">{message}</p>}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100">
            <button
              type="submit"
              className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
              disabled={status === 'submitting'}
            >
              {status === 'submitting' ? 'Creating...' : 'Create User'}
            </button>
            <Link href="/dashboard/users" className={buttonClasses({ variant: 'secondary' })}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </PageContainer>
  );
}
