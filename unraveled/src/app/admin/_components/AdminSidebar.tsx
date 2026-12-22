'use client';

import { useState } from 'react';
import {
  Inbox,
  Telescope,
  FileCheck,
  Library,
  Radio,
  Settings,
  Search,
  ArrowUpRight,
  type LucideIcon,
} from 'lucide-react';

export interface SidebarSubItem {
  id: string;
  label: string;
  /** If set, clicking navigates to this URL (full-page nav) instead of calling onSelect. */
  href?: string;
}

export interface SidebarItem {
  /** Navigates to this view when clicked (or to first subItem if present) */
  id: string;
  label: string;
  subItems?: SidebarSubItem[];
  /** If set, clicking navigates to this URL (full-page nav) instead of calling onSelect. */
  href?: string;
}

export interface SidebarGroup {
  label: string;
  items: SidebarItem[];
}

interface AdminSidebarProps {
  groups: SidebarGroup[];
  activeView: string;
  onSelect: (view: string) => void;
  /** Site URL for the back-link */
  siteHref?: string;
  feedbackHref?: string;
}

const icons: Record<string, LucideIcon> = {
  Home: Inbox,
  Research: Telescope,
  Editorial: FileCheck,
  Knowledge: Library,
  Distribution: Radio,
  'More tools': Settings,
};
export function AdminSidebar({ groups, activeView, onSelect, siteHref = '/' }: AdminSidebarProps) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const matches = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (g.label + ' ' + i.label).toLowerCase().includes(query)),
    }))
    .filter((g) => g.items.length);
  return (
    <div className="ut-rail">
      <a href="/admin/command-center" className="ut-brand">
        <span>U</span> Unraveled Truth
      </a>
      <label className="ut-search">
        <Search size={15} />
        <input
          type="search"
          aria-label="Find a tool"
          placeholder="Find a tool"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSearch('');
            const first = matches[0]?.items[0]?.href;
            if (e.key === 'Enter' && first) location.assign(first);
          }}
        />
      </label>
      <nav aria-label="Admin navigation">
        {matches.map((g) => {
          const Icon = icons[g.label] ?? Inbox;
          const content = (
            <>
              <h2>
                <Icon size={14} />
                {g.label}
              </h2>
              {g.items.map((item) =>
                item.href ? (
                  <a
                    key={item.id}
                    href={item.href}
                    aria-current={activeView === item.id ? 'page' : undefined}
                  >
                    {item.label}
                  </a>
                ) : (
                  <button key={item.id} onClick={() => onSelect(item.id)}>
                    {item.label}
                  </button>
                ),
              )}
            </>
          );
          return g.label === 'More tools' ? (
            <details
              key={g.label}
              open={g.items.some((item) => item.id === activeView) || (matches[0]?.label === g.label && !!query)}
            >
              <summary>{g.label}</summary>
              <section>{content}</section>
            </details>
          ) : (
            <section key={g.label}>
              {content}
            </section>
          );
        })}
        {!matches.length && <p>No matching tools</p>}
      </nav>
      <a className="ut-site" href={siteHref}>
        Public site <ArrowUpRight size={14} />
      </a>
    </div>
  );
}
