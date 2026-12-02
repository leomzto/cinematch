import { createRequire } from 'node:module';
import path from 'node:path';
import type { Config } from 'jest';

const nodeRequire = createRequire(import.meta.url);

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: 'test/.*\\.e2e-spec\\.ts$',
  transform: {
    '^.+\\.ts$': 'ts-jest',
    '^.+\\.js$': ['ts-jest', { tsconfig: { allowJs: true } }],
  },
  transformIgnorePatterns: ['/node_modules/(?!(jose|oauth4webapi|openid-client)/)'],
  moduleNameMapper: {
    '^pdfkit$': path.join(path.dirname(nodeRequire.resolve('pdfkit')), 'pdfkit.standalone.js'),
  },
  testEnvironment: 'node',
};

export default config;
