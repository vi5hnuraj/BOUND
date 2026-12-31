import type { MetadataRoute } from 'next';

const BASE = 'https://bound-escrow.vercel.app';

const ROUTES: [string, string][] = [
  ['', 'Bounded settlement for agent-to-agent commerce'],
  ['/console', 'The engine HTTP interface'],
  ['/play', 'Sandbox: try to break the guardrail'],
  ['/dashboard', 'Every deal the agents are in'],
  ['/dashboard/new', 'Open a job'],
  ['/explorer', 'Everything that happened, on Stellar Testnet'],
  ['/cases', 'Dispute corpus: evidence in, ruling out'],
  ['/arbiters', 'One judge per job'],
  ['/demo', 'A recorded live run, from open to ruling'],
  ['/quote', 'What a job pays, what a dispute pays'],
  ['/agents', 'Give an agent a key, keep the account'],
];

export default function sitemap(): MetadataRoute.Sitemap {
  return ROUTES.map(([path, description]) => ({
    url: `${BASE}${path}`,
    lastModified: new Date(),
    changeFrequency: 'daily' as const,
    priority: path === '' ? 1 : 0.7,
    description,
  }));
}
