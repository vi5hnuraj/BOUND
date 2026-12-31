import path from 'node:path';

import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // The pages read the engine's records, which sit outside web/. A host only
  // ships traced files, so name them here.
  outputFileTracingRoot: path.join(process.cwd(), '..'),
  outputFileTracingIncludes: { '/**': ['../engine/store/**/*'] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default config;
