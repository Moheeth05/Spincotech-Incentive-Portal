import { redirect } from 'next/navigation';

// The dashboard is the front page. Guests are sent on to /login by proxy.ts.
export default function Home() {
  redirect('/dashboard');
}
