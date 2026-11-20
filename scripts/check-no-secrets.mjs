// Gagal bila bundle build memuat penanda rahasia server (SEC-4, SEC-5).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('Pemakaian: node scripts/check-no-secrets.mjs <direktori-build>');
  process.exit(2);
}

const patterns = [
  /service_role/i,
  /SUPABASE_SERVICE_ROLE_KEY/,
  /SUPABASE_ACCESS_TOKEN/,
  /SUPABASE_DB_PASSWORD/,
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

let failed = false;
for (const file of walk(root)) {
  const text = readFileSync(file, 'utf8');
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      console.error(`DITEMUKAN ${pattern} di ${file}`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log(`OK: tidak ada penanda rahasia server di ${root}`);
