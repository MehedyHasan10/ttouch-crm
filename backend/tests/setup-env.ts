import { config } from 'dotenv';

// Tests always use .env.test (a separate database), never the development .env.
config({ path: '.env.test', override: true });
process.env.NODE_ENV = 'test';
