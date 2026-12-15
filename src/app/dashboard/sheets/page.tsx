import { redirect } from 'next/navigation';

// The old "Uploaded Sheets" page is now part of Uploads.
export default function SheetsPage() {
  redirect('/dashboard/uploads');
}
