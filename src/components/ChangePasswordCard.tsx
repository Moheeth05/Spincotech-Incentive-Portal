'use client';

import { useState } from 'react';
import { changePassword } from '@/lib/api';
import PasswordField from '@/components/PasswordField';
import Card from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/Button';

const MIN_PASSWORD_LENGTH = 6;

const passwordFieldClasses =
  'rounded-lg border border-gray-300 bg-white text-gray-900 placeholder-gray-400 px-3 py-2.5 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

const lockIcon = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="10" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const emptyForm = { currentPassword: '', newPassword: '', confirmPassword: '' };

// "Change password" section of My Profile. Used for every account type.
export default function ChangePasswordCard() {
  const [form, setForm] = useState(emptyForm);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm({ ...form, [e.target.name]: e.target.value });
    if (status !== 'submitting') setStatus('idle');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (form.newPassword !== form.confirmPassword) {
      setStatus('error');
      setMessage('New passwords do not match');
      return;
    }
    if (form.newPassword === form.currentPassword) {
      setStatus('error');
      setMessage('New password must be different from your current password');
      return;
    }
    setStatus('submitting');
    setMessage('');
    try {
      const data = await changePassword(form.currentPassword, form.newPassword);
      setForm(emptyForm);
      setStatus('success');
      setMessage(data.message);
    } catch (err) {
      setStatus('error');
      setMessage((err as Error).message);
    }
  }

  return (
    <Card className="p-5 sm:p-6 mt-6 animate-rise">
      <h2 className="text-lg font-bold text-gray-900">Change Password</h2>
      <p className="text-sm text-gray-500 mt-1">Enter your current password, then choose a new one.</p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-5 max-w-md">
        <div>
          <label htmlFor="currentPassword" className="block text-sm font-medium text-gray-700 mb-1.5">
            Current Password
          </label>
          <PasswordField
            id="currentPassword"
            name="currentPassword"
            className={passwordFieldClasses}
            placeholder="Your current password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={handleChange}
            required
            icon={lockIcon}
          />
        </div>

        <div>
          <label htmlFor="newPassword" className="block text-sm font-medium text-gray-700 mb-1.5">
            New Password
          </label>
          <PasswordField
            id="newPassword"
            name="newPassword"
            className={passwordFieldClasses}
            placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={form.newPassword}
            onChange={handleChange}
            required
            icon={lockIcon}
          />
        </div>

        <div>
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-1.5">
            Confirm New Password
          </label>
          <PasswordField
            id="confirmPassword"
            name="confirmPassword"
            className={passwordFieldClasses}
            placeholder="Re-enter your new password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={form.confirmPassword}
            onChange={handleChange}
            required
            icon={lockIcon}
          />
        </div>

        <div className="flex flex-col gap-3 items-start">
          <button type="submit" className={buttonClasses({})} disabled={status === 'submitting'}>
            {status === 'submitting' ? 'Updating...' : 'Update Password'}
          </button>
          {status === 'error' && <p className="error" role="alert">{message}</p>}
          {status === 'success' && (
            <p className="text-sm font-medium text-green-700" role="status">
              {message}
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}
