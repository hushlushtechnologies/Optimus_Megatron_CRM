import type { NextConfig } from "next";

/*
 * The Supabase Storage host, derived from the public URL so it never has to be
 * written twice. Images are served from <project>.supabase.co/storage/v1/...
 *
 * next/image refuses any remote host that isn't listed here, so without this
 * no vehicle photo could be rendered through <Image />.
 */
function supabaseImageHost(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;

  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

const supabaseHost = supabaseImageHost();

/*
 * Security headers on every response.
 *   X-Frame-Options          nobody can embed the admin inside their page (clickjacking)
 *   X-Content-Type-Options   the browser trusts our declared file types
 *   Referrer-Policy          internal URLs aren't leaked to other sites
 *   Permissions-Policy       no camera/mic/location unless we add it deliberately
 *   Strict-Transport-Security  always HTTPS once visited
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: supabaseHost
      ? [
          {
            protocol: "https",
            hostname: supabaseHost,
            pathname: "/storage/v1/object/public/**",
          },
        ]
      : [],
  },

  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },

  /*
   * Export routes read the logo off the file system at request time, so the
   * asset has to be traced into the serverless bundle or it is missing in
   * production.
   *
   * ExcelJS and jsPDF can only embed raster images, so the generators look for
   * public/logo.png. Add that PNG and every export carries the mark; without
   * it they still generate, just unbranded.
   */
  outputFileTracingIncludes: {
    "/admin/inventory/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/leads/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/customers/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/test-drives/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/sales/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/sales/payments/export": ["./public/logo.png", "./public/logo/main-logo.svg"],
    "/admin/sales/documents/[id]/pdf": ["./public/logo.png", "./public/logo/main-logo.svg"],
  },
};

export default nextConfig;
