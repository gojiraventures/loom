'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { SIDEBAR_GROUPS } from './navigation';

interface AdminShellProps {
  sidebar: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Two-column admin layout: fixed sidebar + scrollable content pane.
 * Expects the parent (layout.tsx) to have set data-theme="light".
 */
export function AdminShell({ sidebar, children }: AdminShellProps) {
  const path = usePathname();
  const group = SIDEBAR_GROUPS.find(g => g.items.some(item => item.href === path));
  const item = group?.items.find(i => i.href === path);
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
        {item && group && group.label !== 'Home' && (
          <nav aria-label="Breadcrumb" className="ut-crumbs">
            <a href="/admin/command-center">Today</a>
            <span aria-hidden="true">/</span>
            <span>{group.label}</span>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{item.label}</span>
          </nav>
        )}
        {children}
      </div>
    </div>
  );
}
