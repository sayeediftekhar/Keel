// Keel's workflow security check (D28), run by `keel-ci.mjs workflows`. Node built-ins only.
// Reads every .github/workflows/*.yml as text (no YAML parser to install) and flags:
//
//   untrusted-checkout  pull_request_target or workflow_run (which hold secrets and a write token)
//                       checking out the PR's code: head ref/sha/repo, or a refs/pull/… ref
//   write-all           permissions: write-all
//   script-injection    attacker-controlled event text (titles, bodies, comments, branch names,
//                       commit messages) expanded with ${{ }} inside a run: script; pass it
//                       through env: and quote the variable instead
//
// Warn by default (ci.workflows: warn | fail). `node workflows.mjs --mode=fail` runs it without a lock.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRIVILEGED = /\b(pull_request_target|workflow_run)\b/;
const UNTRUSTED_REF = new RegExp(String.raw`\$\{\{\s*github\.event\.(?:pull_request\.head\.(?:ref|sha|repo\.full_name)`
  + String.raw`|workflow_run\.(?:head_branch|head_sha|head_repository[\w.]*|pull_requests\[\d+\]\.head\.(?:ref|sha)))`
  + String.raw`\s*\}\}|refs\/(?:remotes\/)?pull\/`);
const UNTRUSTED_TEXT = new RegExp(String.raw`\$\{\{[^}]*\b(?:github\.head_ref|github\.event\.(?:`
  + String.raw`(?:issue|discussion)\.(?:title|body)`
  + String.raw`|pull_request\.(?:title|body|head\.ref|head\.label|head\.repo\.default_branch)`
  + String.raw`|(?:comment|review|review_comment)\.body|pages\b[^}]*\.page_name`
  + String.raw`|(?:head_commit|commits\b[^}]*)\.(?:message|author\.(?:email|name))))\b[^}]*\}\}`);
const WRITE_ALL = /^\s*permissions:\s*["']?write-all["']?\s*(?:#.*)?$/;

const MESSAGES = {
  'untrusted-checkout': 'a privileged trigger (pull_request_target / workflow_run) checks out the PR\'s code, '
    + 'which then runs with the repository\'s secrets and a write token. Use pull_request, or check out the '
    + 'base and never run the PR\'s code',
  'write-all': 'permissions: write-all gives every step write access to everything. Grant the scopes the job needs',
  'script-injection': 'attacker-controlled text is expanded inside a run: script, so a crafted title, comment or '
    + 'branch name runs as shell. Pass it through env: and use "$VAR"',
};

/** Steps as [{ start (1-based), lines }], split at list items. */
function steps(lines) {
  const out = [];
  lines.forEach((l, i) => {
    if (/^\s*-\s+\S/.test(l)) out.push({ start: i + 1, lines: [l] });
    else if (out.length) out[out.length - 1].lines.push(l);
  });
  return out;
}

/** Line numbers (1-based) whose text belongs to a run: script, with that text. */
function runLines(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(-\s+)?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const keyIndent = m[1].length + (m[2] ? m[2].length : 0);
    if (!/^[|>]/.test(m[3])) { out.push([i + 1, m[3]]); continue; }
    for (let j = i + 1; j < lines.length; j++) {
      const indent = lines[j].search(/\S/);
      if (indent !== -1 && indent <= keyIndent) break;
      out.push([j + 1, lines[j]]);
    }
  }
  return out;
}

/** Pure: findings for one workflow file: [{ file, line, rule, message }]. */
export function workflowFindings(file, text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const found = [];
  const add = (line, rule) => found.push({ file, line, rule, message: MESSAGES[rule] });
  const jobsAt = lines.findIndex((l) => /^jobs:/.test(l));
  if (PRIVILEGED.test(lines.slice(0, jobsAt === -1 ? lines.length : jobsAt).join('\n'))) {
    for (const s of steps(lines)) {
      if (!/uses:\s*['"]?actions\/checkout@/.test(s.lines.join('\n'))) continue;
      const at = s.lines.findIndex((l) => UNTRUSTED_REF.test(l));
      if (at !== -1) add(s.start + at, 'untrusted-checkout');
    }
  }
  lines.forEach((l, i) => { if (WRITE_ALL.test(l)) add(i + 1, 'write-all'); });
  for (const [n, l] of runLines(lines)) if (UNTRUSTED_TEXT.test(l)) add(n, 'script-injection');
  return found.sort((a, b) => a.line - b.line);
}

/** keel-ci.mjs workflows: annotate each finding; exit 1 only in fail mode. */
export function main(_cmd, mode, root = process.cwd()) {
  const dir = path.join(root, '.github', 'workflows');
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort(); } catch { /* no workflows */ }
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  const found = names.flatMap((f) => workflowFindings(`.github/workflows/${f}`, read(f)));
  const level = mode === 'fail' ? 'error' : 'warning';
  for (const f of found) console.log(`::${level} file=${f.file},line=${f.line}::[${f.rule}] ${f.message}.`);
  if (!found.length) console.log(`Workflows: ${names.length} file(s), no unsafe trigger, permission or script.`);
  if (found.length && mode === 'fail') process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main('workflows', process.argv.includes('--mode=fail') ? 'fail' : 'warn');
}
