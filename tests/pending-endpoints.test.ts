import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PENDING_ENDPOINTS } from '@/lib/api/http-client';

/**
 * Plan §2.1: every endpoint the frontend relies on that the backend hasn't confirmed must be marked
 * pending in the HTTP client AND listed as Missing / Proposed in the readiness report, so neither can drift.
 */
const report = readFileSync(join(__dirname, '..', 'docs', 'BACKEND_INTEGRATION_READINESS_REPORT.md'), 'utf8');
const rows = report.split('\n').filter((l) => /^\| \d+ \|/.test(l));
const contract = readFileSync(join(__dirname, '..', 'src', 'lib', 'api', 'contract.ts'), 'utf8');

describe('pending backend endpoints are labelled consistently', () => {
  it.each(PENDING_ENDPOINTS.map((e) => [e]))('%s is in the readiness report as not confirmed', (endpoint) => {
    const [method, path] = endpoint.split(' ');
    const row = rows.find((r) => r.includes(`\`${method} ${path}\``));
    expect(row, `no report row for ${endpoint}`).toBeDefined();
    expect(row).toMatch(/\*\*Missing\*\*|Proposed \(FE, flagged\)/);
    expect(row).not.toMatch(/Confirmed/);
  });

  it('proposed contract types are tagged @pending in contract.ts', () => {
    for (const t of ['DeviceAuditRecord', 'PushSubscriptionRequest', 'PushUnsubscribeRequest', 'PushPayload']) {
      const at = contract.indexOf(`export interface ${t} `);
      expect(at, t).toBeGreaterThan(0);
      expect(contract.slice(Math.max(0, at - 600), at)).toContain('@pending');
    }
    expect(contract).toContain('PENDING BACKEND CONFIRMATION');
  });

  // Merge with origin/main (e310c82): account and staff calls follow the real backend's shapes. They are not
  // pending any more, but they are not "Confirmed" by this repository's integration tests either.
  it('account and staff types follow the real API section, and their report rows no longer say Missing', () => {
    const section = contract.indexOf('ACCOUNTS AND STAFF');
    const pending = contract.indexOf('PENDING BACKEND CONFIRMATION');
    for (const t of ['RegisterInput', 'AcceptInviteInput', 'StaffMember', 'StaffInvite', 'StaffUpdate']) {
      const at = contract.indexOf(`export interface ${t} `);
      expect(at, t).toBeGreaterThan(section);
      expect(at, t).toBeLessThan(pending);
    }
    for (const e of ['POST /auth/register', 'POST /auth/accept-invite', 'POST /auth/logout', 'GET /staff']) {
      const row = rows.find((r) => r.includes(`\`${e}\``));
      expect(row, `no report row for ${e}`).toBeDefined();
      expect(row).toMatch(/Built against the backend/);
      expect(row).not.toMatch(/\*\*Missing\*\*|Confirmed/);
    }
  });
});
