import { createRequire } from 'node:module';
import path from 'node:path';
import type { Config } from 'jest';

const nodeRequire = createRequire(import.meta.url);

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': 'ts-jest',
    '^.+\\.js$': ['ts-jest', { tsconfig: { allowJs: true } }],
  },
  transformIgnorePatterns: ['/node_modules/(?!(jose|oauth4webapi|openid-client)/)'],
  // pdfkit's default Node build pulls ESM-only deps (fontkit/unicode-properties) that Jest cannot
  // load as CommonJS; its standalone bundle is self-contained CommonJS.
  moduleNameMapper: {
    '^pdfkit$': path.join(path.dirname(nodeRequire.resolve('pdfkit')), 'pdfkit.standalone.js'),
  },
  collectCoverageFrom: ['**/*.ts', '!main.ts'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};

export default config;
