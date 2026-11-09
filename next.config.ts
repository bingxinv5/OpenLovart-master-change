import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build a self-contained production runtime so production workstations never
  // need the TypeScript source tree or a local npm install.
  output: 'standalone',
  outputFileTracingRoot: __dirname,
  outputFileTracingExcludes: {
    // The public model catalog is already inlined by webpack; do not copy a src tree into the runtime.
    '/*': ['.runtime/**/*', '.venv/**/*', 'src/lib/local-image-models.json'],
  },
  productionBrowserSourceMaps: false,
  devIndicators: {
    position: 'bottom-right',
  },
  experimental: {
    serverSourceMaps: false,
    serverActions: {
      bodySizeLimit: '100mb',
    },
  },
};

export default nextConfig;
