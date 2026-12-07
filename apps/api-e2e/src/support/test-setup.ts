/* eslint-disable */
import axios from 'axios';
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

// The API under test boots from the workspace-root .env; load the same file so
// the e2e helper can sign Telegram payloads with the very same bot token.
for (const candidate of [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../../.env'),
]) {
  loadDotenv({ path: candidate, quiet: true, override: false });
}

axios.defaults.baseURL = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? '3000'}`;
