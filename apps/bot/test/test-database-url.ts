/**
 * The bot's e2e suite resets its database. It gets its own copy of TEST_DATABASE_URL with `_bot` appended to the
 * database name, because turbo runs it in parallel with the API suite, which resets the base database.
 */
export function botTestDatabaseUrl(): string {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) {
    throw new Error('TEST_DATABASE_URL is not set; the e2e tests need a dedicated database they may wipe');
  }
  const url = new URL(base);
  const baseName = url.pathname.slice(1);
  if (!/test/i.test(baseName)) {
    throw new Error(`Refusing to run e2e tests against "${baseName}": the database name must contain "test"`);
  }
  url.pathname = `/${baseName}_bot`;
  return url.toString();
}
