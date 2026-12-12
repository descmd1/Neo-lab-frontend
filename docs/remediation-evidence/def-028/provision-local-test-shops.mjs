// Provision two marked DEF-028 test shops in the ISOLATED local test database only.
// Same root of trust as the backend's integration harness (direct operator insert), never for shared databases.
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const BE = process.argv[2];
const OUT = process.argv[3];
const require = createRequire(`${BE}/package.json`);
const pg = require('pg');
const { generateOperatorKey } = await import(`file:///${BE}/dist/src/operator/keys.js`);
const { createRegistrationInvite } = await import(`file:///${BE}/dist/src/operator/commands.js`);
const API = 'http://127.0.0.1:3100';
const OWNER_URL = 'postgres://afro:it-only-owner-pw@localhost:55433/afro_def028_it';
if (!OWNER_URL.includes('afro_def028_it') || !API.startsWith('http://127.0.0.1')) throw new Error('local isolated target only');

const run = Date.now().toString(36);
const key = generateOperatorKey();
const client = new pg.Client({ connectionString: OWNER_URL });
await client.connect();
await client.query(
  `INSERT INTO operator_account (handle, display_name, public_key, fingerprint, created_at, added_via)
   VALUES ($1, 'DEF028 integration harness', $2, $3, now(), 'bootstrap') ON CONFLICT (handle) DO NOTHING`,
  ['def028-it', key.publicKey, key.fingerprint],
);
const shops = {};
for (const s of ['A', 'B']) {
  const email = `def028-owner-${s.toLowerCase()}-${run}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const { code } = await createRegistrationInvite(
    { client, origin: 'def028-it', now: () => new Date(), key },
    { note: `DEF028 TEST ${s}`, reason: 'DEF-028 real-backend integration run (isolated local DB)', email, days: 1 },
  );
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ registrationCode: code, businessName: `DEF028 TEST ${s}`, currency: 'NGN', timezone: 'Africa/Lagos', ownerName: `Owner ${s}`, email, password }),
  });
  if (res.status !== 201) throw new Error(`register ${s}: ${res.status} ${await res.text()}`);
  shops[s] = { email, password, token: (await res.json()).accessToken };
}
await client.end();
const id = randomUUID();
const p = await fetch(`${API}/products`, {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${shops.A.token}` },
  body: JSON.stringify({ id, name: 'DEF028 TEST Garri', category: '', reorderLevelBase: 0, isFavourite: false,
    units: [{ id: randomUUID(), name: 'kg', factor: 1, isBase: true, isDefaultSale: true, allowFraction: true, sellPriceMinor: 120000 }] }),
});
if (p.status !== 204) throw new Error(`product: ${p.status} ${await p.text()}`);
writeFileSync(OUT, [
  `STAGING_API_URL=http://127.0.0.1:3100`,
  `STAGING_DEF028_CONFIRM=I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS`,
  `STAGING_SHOP_A_OWNER_EMAIL=${shops.A.email}`, `STAGING_SHOP_A_OWNER_PASSWORD=${shops.A.password}`,
  `STAGING_SHOP_B_OWNER_EMAIL=${shops.B.email}`, `STAGING_SHOP_B_OWNER_PASSWORD=${shops.B.password}`,
  `STAGING_TEST_EMAIL_DOMAIN=example.test`, ''].join('\n'));
console.log('provisioned: DEF028 TEST A, DEF028 TEST B, product DEF028 TEST Garri in A');
