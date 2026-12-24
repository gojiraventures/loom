import type { ReactNode } from 'react';

interface Props {
  /** Retained so existing call sites compile; the research is open now. */
  requiredRole?: 'registered' | 'paid';
  feature?: string;
  children: ReactNode;
}

/**
 * Phase 6 — the research is open. This component used to gate content behind a
 * paid/registered role and show a PaywallPrompt; it now always renders its
 * children. Kept (rather than deleted) so every call site keeps working and the
 * gate can be reinstated in one place if ever needed.
 */
export function ContentGate({ children }: Props) {
  return <>{children}</>;
}
