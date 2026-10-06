/** @type {import('next').NextConfig} */
const nextConfig = {
  // Strict mode double-runs effects in development, which would open the camera and load the model twice.
  reactStrictMode: false,
};

export default nextConfig;
