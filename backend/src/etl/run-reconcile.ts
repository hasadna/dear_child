import pg from 'pg';
import { loadConfig } from '../config/env.js';
import { reconcileCentroidCoordinatesFromKnownStreets } from './location-reconciler.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const connStr = config.databaseEtlUrl || process.env.DATABASE_URL;
  if (!connStr) {
    console.error('DATABASE_URL is required to run location reconciliation.');
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: connStr });
  await client.connect();
  try {
    const summary = await reconcileCentroidCoordinatesFromKnownStreets(client);
    console.log(JSON.stringify(summary));
  } finally {
    await client.end();
  }
}

void main();
