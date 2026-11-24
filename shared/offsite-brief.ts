import type { OffsiteActivity, OffsiteEngagement } from './offsite-activity.ts';
import type { SourceResult } from './offsite.ts';

export interface BriefPost {
  entryId: number;
  brand: string;
  url: string;
  platform: string;
  title: string;
  evidence: string;
  publishedAt: string | null;
  firstSeen: string;
  observedAt: string;
  priceText: string | null;
  amount: number | null;
  currency: string | null;
  asin: string | null;
  code: string | null;
  eventId: number;
  revision: number;
  activity: OffsiteActivity;
  engagement: OffsiteEngagement[];
}
export interface BriefOffer {
  brand: string;
  product: string;
  price: string | null;
  previous: number | null;
  windowLow: number | null;
  conditions: string;
  kind: 'published' | 'updated' | 'discovered' | 'older';
  time: string;
  posts: BriefPost[];
}
export interface BriefCoverage {
  brandId: number;
  brand: string;
  at: string | null;
  status: string;
  failed: string[];
  slickdealsIssue: SourceResult | null;
}
export interface MorningBrief {
  since: string;
  until: string;
  cursor: number;
  offers: BriefOffer[];
  unassigned: number;
  coverage: BriefCoverage[];
}
