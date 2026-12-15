import type { SidebarGroup } from './AdminSidebar';

export const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    label: 'Command',
    items: [
      { id: 'command-center', label: 'Command Center', href: '/admin/command-center' },
    ],
  },
  {
    label: 'Research',
    items: [
      { id: 'studio', label: 'Studio', href: '/admin/studio' },
      { id: 'thread', label: 'Discovery', href: '/admin?view=thread' },
      { id: 'media',  label: 'Media Library', href: '/admin?view=media' },
    ],
  },
  {
    label: 'Content',
    items: [
      { id: 'dossiers',  label: 'Dossier Workshop', href: '/admin/dossiers' },
      { id: 'health',    label: 'Content Health', href: '/admin/health' },
      { id: 'editorial', label: 'Editorial', href: '/admin?view=editorial' },
    ],
  },
  {
    label: 'Knowledge',
    items: [
      { id: 'knowledge', label: 'Knowledge Hub', href: '/admin/knowledge' },
    ],
  },
  {
    label: 'Distribution',
    items: [
      { id: 'social', label: 'Distribution Desk', href: '/admin/distribution' },
      { id: 'replies', label: 'Replies', href: '/admin/distribution?view=replies' },
      { id: 'performance', label: 'Performance', href: '/admin/distribution?view=performance' },
      { id: 'promo', label: 'Promo Codes', href: '/admin?view=promo' },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'agents',    label: 'Agents', href: '/admin?view=agents' },
      { id: 'inbox',     label: 'Inbox', href: '/admin?view=inbox' },
      { id: 'analytics', label: 'Analytics', href: '/admin?view=analytics' },
      { id: 'services',  label: 'Service Health', href: '/admin/services' },
    ],
  },
];
