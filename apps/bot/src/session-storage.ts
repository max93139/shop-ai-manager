import { StorageAdapter } from 'grammy';
import { prisma } from '@shop-ai/database';
import { describeError } from './bot-error';

/** The stored form of a session; any other writer of the `sessions` table must use it too. */
export const serializeSession = (value: unknown): string => JSON.stringify(value);

export function createPrismaSessionStorage<T>(): StorageAdapter<T> {
  return {
    /** Lets a database error through: an empty session returned here would be saved over the customer's cart. */
    async read(key: string): Promise<T | undefined> {
      const record = await prisma.session.findUnique({ where: { key } });
      if (!record || !record.value) return undefined;
      try {
        return JSON.parse(record.value) as T;
      } catch {
        // Retrying cannot repair the value, so the customer gets a new session instead of an error on every update.
        console.error('A stored session is not valid JSON and is replaced with a new one');
        return undefined;
      }
    },

    async write(key: string, value: T): Promise<void> {
      try {
        const serialized = serializeSession(value);
        await prisma.session.upsert({
          where: { key },
          update: { value: serialized },
          create: { key, value: serialized },
        });
      } catch (err) {
        console.error('Error writing a session:', describeError(err));
      }
    },

    async delete(key: string): Promise<void> {
      try {
        await prisma.session.delete({
          where: { key },
        });
      } catch {
        // Ignore deletion of non-existing records
      }
    },

    async has(key: string): Promise<boolean> {
      try {
        const count = await prisma.session.count({
          where: { key },
        });
        return count > 0;
      } catch {
        return false;
      }
    },
  };
}
