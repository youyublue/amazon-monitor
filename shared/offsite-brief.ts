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
  engagement?: { at: string; views?: string; votes?: string; comments?: string }[];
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
}
export interface MorningBrief {
  since: string;
  until: string;
  cursor: number;
  offers: BriefOffer[];
  unassigned: number;
  coverage: BriefCoverage[];
}
