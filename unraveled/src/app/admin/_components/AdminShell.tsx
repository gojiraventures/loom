'use client';

import React from 'react';

interface AdminShellProps {
  sidebar: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Two-column admin layout: fixed sidebar + scrollable content pane.
 * Expects the parent (layout.tsx) to have set data-theme="light".
 */
export function AdminShell({ sidebar, children }: AdminShellProps) {
  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-ground text-text-primary" style={{ fontFamily: 'var(--font-sans)' }}>
      {/* Sidebar */}
      <aside
        className="w-full max-md:!relative max-md:!h-auto md:w-60 shrink-0 border-r border-border bg-ground-light flex flex-col"
        style={{ position: 'sticky', top: 0, height: '100vh', overflowY: 'auto' }}
      >
        <details className="md:hidden"><summary className="p-4 cursor-pointer">Unraveled Truth · Admin menu</summary>{sidebar}</details>
        <div className="hidden md:block h-full">{sidebar}</div>
      </aside>

      {/* Main content */}
      <div className="ut-content flex-1 min-w-0 overflow-auto" id="admin-workspace">
        {children}
      </div>
    </div>
  );
}
