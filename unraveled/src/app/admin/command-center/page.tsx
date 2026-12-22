'use client';

import { AdminShell } from '../_components/AdminShell';
import { AdminSidebar } from '../_components/AdminSidebar';
import { SIDEBAR_GROUPS } from '../_components/navigation';
import { CommandCenterView } from '../_components/CommandCenterView';

// ── Sidebar ────────────────────────────────────────────────────────────────────



// ── Page ───────────────────────────────────────────────────────────────────────

export default function CommandCenterPage() {
  return (
    <AdminShell
      sidebar={
        <AdminSidebar
          groups={SIDEBAR_GROUPS}
          activeView="command-center"
          onSelect={() => {}}
          siteHref="/"
          feedbackHref="/admin/feedback"
        />
      }
    >
      <div className="px-6 py-8 max-w-7xl mx-auto">
        <CommandCenterView />
      </div>
    </AdminShell>
  );
}
