import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Photos are sent to server actions (new pin, bulk add, photo uploads).
      // The browser shrinks them to at most TARGET_UPLOAD_BYTES (2 MB,
      // src/lib/photo-limits.ts), but the default limit here is 1 MB, so a
      // photo between 1 and 2 MB would be refused. 3 MB leaves room for the
      // form fields around it and stays under Vercel's 4.5 MB request cap.
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
