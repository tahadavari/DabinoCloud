import { Suspense } from 'react';
import { Desk } from '../../features/desk';

export default function Page() {
  return <Suspense fallback={<p role="status">Loading workspace…</p>}><Desk /></Suspense>;
}
