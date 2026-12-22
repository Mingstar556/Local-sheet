/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["node:sqlite"],
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
};

export default nextConfig;
