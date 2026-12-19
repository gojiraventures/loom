/** Shared shapes for the graph-review workspace (server route + client UI). */

export type EdgeTable =
  | 'people_relationships'
  | 'institution_relationships'
  | 'people_institutions';

export const EDGE_TABLES: EdgeTable[] = [
  'people_relationships',
  'institution_relationships',
  'people_institutions',
];

export type EdgeAction = 'approve' | 'reject' | 'flip';

export interface ReviewEvidence {
  quote: string;
  source_url: string | null;
}

/** One pipeline-proposed edge, normalized across the three edge tables. */
export interface ReviewEdge {
  table: EdgeTable;
  id: string;
  subject: string;
  subject_type: 'person' | 'institution';
  object: string;
  object_type: 'person' | 'institution';
  relationship_type: string;
  epistemic_status: 'documented' | 'suspected' | 'disputed';
  confidence: number | null;
  review_state: 'proposed' | 'approved' | 'rejected';
  auto_approved: boolean;
  evidence: ReviewEvidence[];
  /** Direction is meaningful and swappable — false for person↔institution (fixed orientation). */
  can_flip: boolean;
}
