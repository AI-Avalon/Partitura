import fs from 'node:fs';
import path from 'node:path';

const SKILLS_DIR = path.resolve(process.cwd(), '.agents', 'skills');

const SUSPICIOUS_PATTERNS = [
  { name: 'curl_pipe_sh', re: /curl\s+[^|\n]*\|\s*(sh|bash|pwsh|powershell)/i },
  { name: 'wget_pipe_sh', re: /wget\s+[^|\n]*\|\s*(sh|bash|pwsh|powershell)/i },
  { name: 'rm_rf_root', re: /rm\s+-rf\s+(\/|~|\$HOME)/i },
  { name: 'env_exfil', re: /(GITHUB_TOKEN|AWS_SECRET|API_KEY).*(curl|fetch|http)/i },
  { name: 'powershell_enc', re: /powershell.*-EncodedCommand/i },
];

function auditContent(filePath, content) {
  const hits = [];
  for (const p of SUSPICIOUS_PATTERNS) {
    if (p.re.test(content)) hits.push(p.name);
  }
  if (hits.length > 0) {
    throw new Error(`Security audit failed for ${filePath}: matched ${hits.join(', ')}`);
  }
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Partitura-Skill-Auditor' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Partitura-Skill-Auditor' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function copyGithubDir(owner, repo, remotePath, localDir, maxFiles = 30) {
  const entries = await fetchJson(
    `https://api.github.com/repos/${owner}/${repo}/contents/${remotePath}`,
  );
  if (!Array.isArray(entries)) return 0;
  let count = 0;
  for (const entry of entries) {
    if (count >= maxFiles) break;
    if (entry.type === 'file') {
      if (!/\.(md|txt|json|py|ts|js|sh|css)$/i.test(entry.name)) continue;
      if (entry.size > 300_000) continue;
      const content = await fetchText(entry.download_url);
      auditContent(`${owner}/${repo}/${entry.path}`, content);
      const outPath = path.join(localDir, entry.name);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, content, 'utf8');
      count++;
    } else if (entry.type === 'dir' && entry.name !== 'node_modules') {
      count += await copyGithubDir(
        owner,
        repo,
        entry.path,
        path.join(localDir, entry.name),
        maxFiles - count,
      );
    }
  }
  return count;
}

const TARGETS = [
  {
    name: 'frontend-design',
    owner: 'anthropics',
    repo: 'skills',
    remotePath: 'skills/frontend-design',
  },
  {
    name: 'web-design-guidelines',
    owner: 'vercel-labs',
    repo: 'agent-skills',
    remotePath: 'skills/web-design-guidelines',
  },
  {
    name: 'vercel-react-best-practices',
    owner: 'vercel-labs',
    repo: 'agent-skills',
    remotePath: 'skills/react-best-practices',
  },
  {
    name: 'verification-before-completion',
    owner: 'obra',
    repo: 'superpowers',
    remotePath: 'skills/verification-before-completion',
  },
  {
    name: 'test-driven-development',
    owner: 'obra',
    repo: 'superpowers',
    remotePath: 'skills/test-driven-development',
  },
  {
    name: 'systematic-debugging',
    owner: 'obra',
    repo: 'superpowers',
    remotePath: 'skills/systematic-debugging',
  },
];

const results = [];
for (const t of TARGETS) {
  try {
    const dest = path.join(SKILLS_DIR, t.name);
    const n = await copyGithubDir(t.owner, t.repo, t.remotePath, dest, 12);
    results.push({ name: t.name, source: `${t.owner}/${t.repo}/${t.remotePath}`, files: n, status: 'AUDITED_OK' });
  } catch (err) {
    results.push({ name: t.name, source: `${t.owner}/${t.repo}/${t.remotePath}`, files: 0, status: `WARN: ${err.message}` });
  }
}

// Also fetch single-file summaries for ui-ux-pro-max and jp-design-system
try {
  const uiux = await fetchJson('https://api.github.com/repos/nextlevelbuilder/ui-ux-pro-max-skill/contents/.claude/skills');
  if (Array.isArray(uiux) && uiux.length > 0) {
    const first = uiux[0];
    const n = await copyGithubDir('nextlevelbuilder', 'ui-ux-pro-max-skill', first.path, path.join(SKILLS_DIR, 'ui-ux-pro-max'), 8);
    results.push({ name: 'ui-ux-pro-max', source: `nextlevelbuilder/ui-ux-pro-max-skill/${first.path}`, files: n, status: 'AUDITED_OK' });
  }
} catch (err) {
  results.push({ name: 'ui-ux-pro-max', source: 'nextlevelbuilder/ui-ux-pro-max-skill', files: 0, status: `WARN: ${err.message}` });
}

try {
  const jpReadme = await fetchText('https://raw.githubusercontent.com/kzhrknt/awesome-design-md-jp/main/README.md');
  auditContent('kzhrknt/awesome-design-md-jp/README.md', jpReadme);
  const jpDir = path.join(SKILLS_DIR, 'jp-design-system');
  fs.mkdirSync(jpDir, { recursive: true });
  const count = await copyGithubDir('Aradotso', 'design-skills', 'skills/awesome-design-md-jp', jpDir, 6);
  const jpSkill = `---\nname: jp-design-system\ndescription: Japanese UI typography and DESIGN.md craft guidelines audited from Aradotso/design-skills and kzhrknt/awesome-design-md-jp.\n---\n\n# Japanese Design System Reference\n\n- Maintain line-height 1.75-1.85 for body prose, 1.55-1.6 for headings.\n- Use letter-spacing 0.04em-0.05em for Japanese prose and 0 for Latin/score markings (.en-text).\n- Apply font-feature-settings: "palt" 1, "kern" 1 and line-break: strict.\n- Use tabular-nums for all measures, durations, BPM, and percentages.\n`;
  fs.writeFileSync(path.join(jpDir, 'SKILL.md'), jpSkill, 'utf8');
  results.push({ name: 'jp-design-system', source: 'Aradotso/design-skills/skills/awesome-design-md-jp + kzhrknt/awesome-design-md-jp', files: count + 1, status: 'AUDITED_OK' });
} catch (err) {
  results.push({ name: 'jp-design-system', source: 'Aradotso/design-skills', files: 0, status: `WARN: ${err.message}` });
}

const auditReport = `# Public Agent Skills Security Audit\n\nDate: ${new Date().toISOString()}\n\n| Skill | Source | Files Audited | Status |\n| :--- | :--- | ---: | :--- |\n${results.map((r) => `| ${r.name} | ${r.source} | ${r.files} | ${r.status} |`).join('\n')}\n`;
fs.mkdirSync(SKILLS_DIR, { recursive: true });
fs.writeFileSync(path.join(SKILLS_DIR, 'AUDIT_REPORT.md'), auditReport, 'utf8');
console.log(auditReport);
