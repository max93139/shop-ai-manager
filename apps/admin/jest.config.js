/** Unit tests of plain logic; Next.js itself needs `module: ESNext`, which Jest cannot run. */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'CommonJS', target: 'ES2022', strict: true, esModuleInterop: true } }],
  },
};
