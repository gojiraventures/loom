import type { SidebarGroup } from './AdminSidebar';

export const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    label: 'Home',
    items: [{ id: 'command-center', label: 'Today', href: '/admin/command-center' }],
  },
  {
    label: 'Research',
    items: [
      { id: 'thread', label: 'Topic leads', href: '/admin/research/leads' },
      { id: 'studio', label: 'Investigations', href: '/admin/research/projects' },
    ],
  },
  {
    label: 'Articles',
    items: [
      { id: 'dossiers', label: 'All articles', href: '/admin/editorial/articles' },
      { id: 'releases', label: 'Releases', href: '/admin/releases' },
      { id: 'security', label: 'Two-step login', href: '/admin/security' },
    ],
  },
  {
    label: 'Knowledge',
    items: [
      { id: 'relationships', label: 'Relationships', href: '/admin/library/relationships' },
      { id: 'knowledge', label: 'Profiles', href: '/admin/library/people' },
      { id: 'media', label: 'Media library', href: '/admin/library/media' },
    ],
  },
  {
    label: 'Distribution',
    items: [
      { id: 'social', label: 'Social content', href: '/admin/distribution/content' },
      { id: 'generate', label: 'Generate & QA', href: '/admin/distribution/generate' },
      { id: 'calendar', label: 'Calendar', href: '/admin/distribution/calendar' },
      { id: 'replies', label: 'Engagement', href: '/admin/distribution/engagement' },
      { id: 'performance', label: 'Performance', href: '/admin/distribution/performance' },
    ],
  },
  {
    label: 'More tools',
    items: [
      { id: 'editorial', label: 'Editorial checks', href: '/admin/editorial/checks' },
      { id: 'citations', label: 'Citation issues', href: '/admin/editorial/citations' },
      { id: 'entities', label: 'Entity review', href: '/admin/editorial/entities' },
      { id: 'promo', label: 'Promo codes', href: '/admin/growth/promotions' },
      { id: 'services', label: 'Service health', href: '/admin/system/health' },
      { id: 'health', label: 'Maintenance', href: '/admin/health' },
      { id: 'jobs', label: 'Jobs', href: '/admin/system/jobs' },
      { id: 'agents', label: 'Agents', href: '/admin/system/agents' },
      { id: 'analytics', label: 'Analytics', href: '/admin/system/analytics' },
      { id: 'feedback', label: 'Feedback', href: '/admin/feedback' },
      { id: 'inbox', label: 'Submissions', href: '/admin/system/submissions' },
    ],
  },
];
