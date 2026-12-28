import type { CreatableRole, UserRole } from '@/lib/roles';

export interface User {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  isVerified: boolean;
  createdAt: string;
  /** Set on logins created from the Employee Master. */
  employeeCode?: string;
}

interface ApiErrorOptions {
  status?: number;
  unverified?: boolean;
}

export class ApiError extends Error {
  status?: number;
  unverified?: boolean;

  constructor(message: string, opts: ApiErrorOptions = {}) {
    super(message);
    this.status = opts.status;
    this.unverified = opts.unverified;
  }
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return data.message || fallback;
}

export async function login(email: string, password: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.message || 'Login failed', { status: res.status, unverified: data.unverified });
  }
  return res.json() as Promise<{ email: string; role: string; name: string }>;
}

export async function register(name: string, email: string, password: string) {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Registration failed'), { status: res.status });
  return res.json() as Promise<{ email: string; message: string }>;
}

export async function verifyOtp(email: string, otp: string) {
  const res = await fetch('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Verification failed'), { status: res.status });
  return res.json() as Promise<{ email: string; role: string; name: string }>;
}

export async function resendOtp(email: string) {
  const res = await fetch('/api/auth/resend-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Failed to resend code'), { status: res.status });
  return res.json() as Promise<{ message: string }>;
}

export async function forgotPassword(email: string) {
  const res = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Failed to send reset code'), { status: res.status });
  return res.json() as Promise<{ message: string }>;
}

export async function resetPassword(email: string, code: string, password: string) {
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, password }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Failed to reset password'), { status: res.status });
  return res.json() as Promise<{ message: string }>;
}

export async function changePassword(currentPassword: string, newPassword: string) {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Failed to change password'), { status: res.status });
  return res.json() as Promise<{ message: string }>;
}

export async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' });
}

export async function getMe(): Promise<User | null> {
  const res = await fetch('/api/auth/me');
  if (!res.ok) throw new ApiError('Failed to load profile', { status: res.status });
  return res.json();
}

export async function getUsers(role?: string): Promise<User[]> {
  const query = role ? `?role=${encodeURIComponent(role)}` : '';
  const res = await fetch(`/api/auth/users${query}`);
  if (res.status === 401 || res.status === 403) {
    throw new ApiError('Session expired', { status: res.status });
  }
  if (!res.ok) throw new ApiError('Failed to load users', { status: res.status });
  return res.json();
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: CreatableRole;
}): Promise<User> {
  const res = await fetch('/api/auth/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.status === 401 || res.status === 403) {
    throw new ApiError('Session expired', { status: res.status });
  }
  if (!res.ok) throw new ApiError(await parseErrorMessage(res, 'Failed to create user'), { status: res.status });
  return res.json();
}
