import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/update-stats.mjs', import.meta.url));
const DAY = 864e5;

// Stands in for GitHub: one contribution per day, and a calendar that counts both end days in full.
const stub = (now) => `
  const RealDate = Date, NOW = RealDate.parse(${JSON.stringify(now)});
  globalThis.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(NOW); }
    static now() { return NOW; }
  };
  globalThis.fetch = async (url, { body }) => {
    const { from, to } = JSON.parse(body).variables;
    const day = (iso) => Math.floor(RealDate.parse(iso) / ${DAY});
    const data = from
      ? { user: { contributionsCollection: { contributionCalendar: { totalContributions: day(to) - day(from) + 1 } } } }
      : { viewer: { repositories: { totalCount: 75 } } };
    return new Response(JSON.stringify({ data }));
  };
`;

function statsAt(now) {
  const cwd = mkdtempSync(join(tmpdir(), 'dev-stats-'));
  try {
    writeFileSync(join(cwd, 'stub.mjs'), stub(now));
    execFileSync(process.execPath, ['--import', './stub.mjs', SCRIPT], {
      cwd, env: { ...process.env, STATS_TOKEN: 'test' },
    });
    return JSON.parse(readFileSync(join(cwd, 'dev-stats.json'), 'utf8'));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('all-time contributions count every day exactly once', () => {
  // The second date is the first day of a new yearly window.
  for (const day of ['2027-01-01', '2026-07-31', '2026-07-30']) {
    const days = (Date.parse(day) - Date.parse('2021-08-01')) / DAY + 1;
    assert.equal(statsAt(`${day}T15:30:00Z`).commits, days, day);
  }
});

test('recent contributions cover 14 calendar days, today included', () => {
  assert.equal(statsAt('2027-01-01T15:30:00Z').contributions, 14);
  assert.equal(statsAt('2027-01-01T00:00:00Z').contributions, 14);
});

test('years change on the anniversary, not half a year early', () => {
  assert.equal(statsAt('2027-02-15T07:00:00Z').years, 5);
  assert.equal(statsAt('2027-07-31T23:59:00Z').years, 5);
  assert.equal(statsAt('2027-08-01T07:00:00Z').years, 6);
});
