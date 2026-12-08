import { test as base } from '@playwright/test';

declare function require(name: string): {
  execFileSync(command: string, args: string[], options: { stdio: 'pipe' }): unknown;
};

const { execFileSync } = require('node:child_process');

// Every test starts with fresh, synthetic data and no sessions. The compose
// file owns disposable PostgreSQL and Redis instances; never point this at a
// development or production stack.
export const test = base.extend<{ resetE2E: void }>({
  resetE2E: [
    async ({ browserName }, use) => {
      void browserName;
      const compose = process.env.E2E_COMPOSE_FILE ?? '../infra/docker-compose.e2e.yml';
      execFileSync('docker', ['compose', '-f', compose, 'run', '--rm', '--no-deps', 'seed'], {
        stdio: 'pipe',
      });
      await use();
    },
    { auto: true, timeout: 120_000 },
  ],
});

export { expect } from '@playwright/test';
