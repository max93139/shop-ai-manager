import { botTestDatabaseUrl } from './test-database-url';

describe('botTestDatabaseUrl', () => {
  const original = process.env.TEST_DATABASE_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = original;
  });

  it('appends _bot to the database name and keeps the rest of the address', () => {
    process.env.TEST_DATABASE_URL = 'postgresql://u:p@localhost:5433/shop_ai_test?schema=public';

    expect(botTestDatabaseUrl()).toBe('postgresql://u:p@localhost:5433/shop_ai_test_bot?schema=public');
  });

  it('refuses a database whose name does not contain "test"', () => {
    process.env.TEST_DATABASE_URL = 'postgresql://u:p@localhost:5433/shop_ai_db';

    expect(() => botTestDatabaseUrl()).toThrow('must contain "test"');
  });

  it('refuses to run without TEST_DATABASE_URL', () => {
    delete process.env.TEST_DATABASE_URL;

    expect(() => botTestDatabaseUrl()).toThrow('TEST_DATABASE_URL is not set');
  });
});
