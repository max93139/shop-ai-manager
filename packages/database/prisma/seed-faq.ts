import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';
import path from 'path';
import { seedFaq } from '../src/faq-defaults';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const prisma = new PrismaClient();

seedFaq(prisma)
  .then(() => console.log('✅ Default FAQ entries are in place'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
