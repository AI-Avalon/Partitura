import { spawnSync } from 'node:child_process';

const OWNER = 'AI-Avalon';
const REPO = 'Partitura';
const API_BASE = `https://api.github.com/repos/${OWNER}/${REPO}`;

function getToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  const res = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
    timeout: 5000,
  });
  const m = (res.stdout || '').match(/^password=(.+)$/m);
  if (!m) {
    throw new Error('GitHub token unavailable from GITHUB_TOKEN or git credential fill.');
  }
  return m[1].trim();
}

function getHeadSha() {
  const res = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
  return (res.stdout || '').trim();
}

async function ghFetch(url, options = {}) {
  const token = getToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Partitura-CI-Helper',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function enablePages() {
  const check = await ghFetch(`${API_BASE}/pages`);
  if (check.ok) {
    const info = await check.json();
    console.log(`GitHub Pages already enabled: ${info.html_url} (build_type=${info.build_type})`);
    if (info.build_type !== 'workflow') {
      const patch = await ghFetch(`${API_BASE}/pages`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ build_type: 'workflow' }),
      });
      console.log('Updated Pages build_type to workflow:', patch.status);
    }
    return;
  }
  const create = await ghFetch(`${API_BASE}/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ build_type: 'workflow' }),
  });
  const body = await create.text();
  if (!create.ok) {
    console.error(`Failed to enable GitHub Pages (${create.status}): ${body}`);
    process.exit(1);
  }
  console.log('Enabled GitHub Pages:', body);
}

async function listRuns(limit = 5) {
  const res = await ghFetch(`${API_BASE}/actions/runs?per_page=${limit}`);
  if (!res.ok) {
    console.error(`Failed to list runs (${res.status}): ${await res.text()}`);
    process.exit(1);
  }
  const data = await res.json();
  for (const r of data.workflow_runs || []) {
    console.log(
      `#${r.id} | ${r.name} | ${r.status}/${r.conclusion ?? 'pending'} | sha=${r.head_sha.slice(0, 7)} | ${r.html_url}`,
    );
  }
}

async function getRunsForSha(sha) {
  const res = await ghFetch(`${API_BASE}/actions/runs?per_page=20`);
  if (!res.ok) {
    throw new Error(`Failed to fetch runs: ${res.status}`);
  }
  const data = await res.json();
  const prefix = sha.slice(0, 12);
  return (data.workflow_runs || []).filter(
    (r) => r.head_sha === sha || r.head_sha.startsWith(prefix) || sha.startsWith(r.head_sha),
  );
}

async function watchRuns(targetSha) {
  const sha = targetSha || getHeadSha();
  console.log(`Watching GitHub Actions runs for commit ${sha.slice(0, 7)}...`);
  const deadline = Date.now() + 20 * 60 * 1000;
  let seenAny = false;
  while (Date.now() < deadline) {
    const runs = await getRunsForSha(sha);
    if (runs.length > 0) {
      seenAny = true;
      const summary = runs.map((r) => `${r.name}:${r.status}/${r.conclusion ?? '-'}`).join(' | ');
      console.log(`[${new Date().toISOString()}] ${summary}`);
      const allCompleted = runs.every((r) => r.status === 'completed');
      if (allCompleted) {
        const failed = runs.filter((r) => r.conclusion !== 'success' && r.conclusion !== 'skipped');
        if (failed.length > 0) {
          console.error('Workflow run(s) failed:');
          for (const f of failed) {
            console.error(`  - ${f.name} (#${f.id}): conclusion=${f.conclusion} ${f.html_url}`);
            await printFailedLogs(f.id);
          }
          process.exit(1);
        }
        console.log('All workflow runs completed with success!');
        return;
      }
    } else if (!seenAny) {
      console.log('Waiting for workflow run registration...');
    }
    await new Promise((r) => setTimeout(r, 10000));
  }
  console.error('Timed out waiting for GitHub Actions runs.');
  process.exit(1);
}

async function printFailedLogs(runId) {
  let targetId = runId;
  if (!targetId) {
    const sha = getHeadSha();
    const runs = await getRunsForSha(sha);
    const failed = runs.find((r) => r.conclusion && r.conclusion !== 'success');
    if (!failed) {
      console.log('No failed run found for HEAD.');
      return;
    }
    targetId = failed.id;
  }
  const jobsRes = await ghFetch(`${API_BASE}/actions/runs/${targetId}/jobs`);
  if (!jobsRes.ok) {
    console.error(`Failed to list jobs for run ${targetId}: ${jobsRes.status}`);
    return;
  }
  const jobsData = await jobsRes.json();
  for (const job of jobsData.jobs || []) {
    if (job.conclusion === 'failure' || job.conclusion === 'cancelled') {
      console.error(`--- Failed Job: ${job.name} (${job.id}) ---`);
      const logRes = await ghFetch(`${API_BASE}/actions/jobs/${job.id}/logs`);
      if (logRes.ok) {
        const text = await logRes.text();
        const lines = text.split(/\r?\n/);
        console.error(lines.slice(-120).join('\n'));
      }
    }
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'enable-pages') {
  await enablePages();
} else if (cmd === 'list') {
  await listRuns(Number(arg) || 5);
} else if (cmd === 'watch') {
  await watchRuns(arg);
} else if (cmd === 'log-failed') {
  await printFailedLogs(arg);
} else {
  console.log('Usage: node scripts/gh-ci.mjs <enable-pages|list|watch [sha]|log-failed [runId]>');
  process.exit(1);
}
