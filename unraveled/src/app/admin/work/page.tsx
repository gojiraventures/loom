import { Suspense } from 'react';
import { WorkPage } from '../_components/CommandCenterView';
export default function Page() {
  return (
    <Suspense fallback="Loading queue…">
      <WorkPage />
    </Suspense>
  );
}
