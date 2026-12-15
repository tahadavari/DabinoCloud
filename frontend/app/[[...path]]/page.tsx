import { Suspense } from 'react';
import { Desk, LoadingWorkspace } from '../../features/desk';

export default function Page() {
  return <Suspense fallback={<LoadingWorkspace />}><Desk /></Suspense>;
}
