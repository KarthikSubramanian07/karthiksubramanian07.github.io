// Refreshes dev-stats.json with live GitHub numbers.
// STATS_TOKEN (PAT with repo scope) → full data incl. private repos.
// GITHUB_TOKEN (Actions auto-token) → contributions accurate, repos kept from previous run.
import { writeFileSync, readFileSync } from 'node:fs';

const USER = process.env.STATS_USER || 'KarthikSubramanian07';
const HAS_PAT = !!process.env.STATS_TOKEN;
const TOKEN = process.env.STATS_TOKEN || process.env.GITHUB_TOKEN;
if (!TOKEN) { console.error('No token; skipping.'); process.exit(0); }

async function gql(query, variables = {}) {
  const r = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!r.ok) throw new Error(`GraphQL ${r.status}`);
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
}

const prevRaw = (() => { try { return readFileSync('dev-stats.json', 'utf8'); } catch { return '{}'; } })();
const prev = JSON.parse(prevRaw);

const firstCommit = new Date('2021-08-01');
const today = new Date();
const beforeAnniversary = today.toISOString().slice(5, 10) < firstCommit.toISOString().slice(5, 10);
const years = today.getUTCFullYear() - firstCommit.getUTCFullYear() - (beforeAnniversary ? 1 : 0);

// Repos: STATS_TOKEN (PAT) can see private + org repos via viewer.
// GITHUB_TOKEN viewer = github-actions[bot] → wrong count; keep previous value.
let repos = prev.repos ?? 0;
if (HAS_PAT) {
  const d = await gql(
    `{viewer{repositories(ownerAffiliations:OWNER,isFork:false){totalCount}}}`
  );
  repos = d.viewer.repositories.totalCount;
  console.log('Repos (PAT):', repos);
} else {
  console.warn('No STATS_TOKEN — keeping previous repos count:', repos);
}

// All-time contributions: walk yearly windows from first commit. The calendar counts
// both end days in full, so each window stops one second before the next one starts.
let commits = 0;
let start = new Date(firstCommit);
const now = new Date();

// Contributions last 14 days, today included.
const firstOfFourteen = new Date(now.getTime() - 13 * 864e5);
const ly = await gql(
  `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{totalContributions}}}}`,
  { login: USER, from: firstOfFourteen.toISOString(), to: now.toISOString() }
);
const contributions = ly.user.contributionsCollection.contributionCalendar.totalContributions;
while (start < now) {
  const nextStart = new Date(start.getTime() + 365 * 864e5);
  const end = new Date(Math.min(nextStart.getTime() - 1000, now.getTime()));
  const d = await gql(
    `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{totalContributions}}}}`,
    { login: USER, from: start.toISOString(), to: end.toISOString() }
  );
  commits += d.user.contributionsCollection.contributionCalendar.totalContributions;
  start = nextStart;
}

const out = { commits, contributions, repos, years, updated: new Date().toISOString().slice(0, 10) };
const next = JSON.stringify(out, null, 2) + '\n';
if (prevRaw.trim() === next.trim()) { console.log('No change.'); }
else { writeFileSync('dev-stats.json', next); console.log('Updated:', out); }
