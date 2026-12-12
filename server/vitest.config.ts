import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './tests/setup-db.ts', fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:54329/lab5_test',
      SUPABASE_URL: 'http://auth.test', SUPABASE_SERVICE_ROLE_KEY: 'test', SUPABASE_JWT_SECRET: 'test-secret-that-is-at-least-32-bytes-long',
      APP_URL: 'http://localhost:5173', CORS_ORIGINS: 'http://localhost:5173', LAB_TIMEZONE: 'Asia/Kolkata',
    },
  },
});
