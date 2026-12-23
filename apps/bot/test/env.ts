import { botTestDatabaseUrl } from './test-database-url';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = botTestDatabaseUrl();
delete process.env.TELEGRAM_BOT_TOKEN;
