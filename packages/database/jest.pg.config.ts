import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testMatch: ['<rootDir>/tests/pg/**/*.pg.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.tests.json' }],
  },
  testEnvironment: 'node',
  testTimeout: 60000,
  maxWorkers: 1,
};

export default config;
