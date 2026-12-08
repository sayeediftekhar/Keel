// Keel's doc-structure checks (D24), run by keel-ci.mjs. Node built-ins only, plus keel-ci.mjs.
//
//   walk   a session with no memory reaches the task ledger from the entry file in at most two
//          reads, and docs/INDEX.md stays a pointer table (no prose after it, about 30 rows at most)
//   dupes  one home per fact: no term is defined (bold at the start of a line) in two of the
//          always-on, law and glossary docs
//
// Both are warn by default (ci.walk, ci.dupes in keel.policy.json); "fail" turns a finding red.

import fs from 'node:fs';
import path from 'node:path';
import { fail, stripManagedBlocks } from './keel-ci.mjs';

export const ENTRY_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md'];
export const FACT_FILES = [...ENTRY_FILES, 'CONTEXT.md', 'LAWS.md', 'GLOSSARY.md'];
export const INDEX = 'docs/INDEX.md';
export const MAX_READS = 2;
export const INDEX_MAX_ROWS = 30;
const INDEX_MAX_INTRO = 5;
// Bold words that label a line rather than define a term (Trap → Rule → Why, ticket fields).
const LABELS = new Set(['why', 'rule', 'trap', 'how to apply', 'status', 'note', 'example', 'reason', 'owner',
  'what to build', 'blocked by', 'current phase', 'blocked on']);

/** Pure: the Markdown files a doc names, by path (`docs/X.md`, a table cell, an @import). */
export function mdRefs(text) {
  const out = new Set();
  for (const m of String(text ?? '').matchAll(/[\w./-]*[\w-]\.md\b/g)) {
    out.add(m[0].replace(/^\.\//, '').replace(/^\/+/, ''));
  }
  return [...out];
}

/** Pure: `@path` import lines (Claude Code loads these with the file, so they cost no read). */
export function imports(text) {
  return [...String(text ?? '').matchAll(/^@([^\s]+)\s*$/gm)].map((m) => m[1]);
}

/** Pure: read(rel) → text or null. Returns {reads: Map(file → reads needed), entries}. */
export function walkReach(read) {
  const entries = ENTRY_FILES.filter((f) => read(f) !== null);
  const reads = new Map();
  let frontier = [];
  for (const e of entries) {
    for (const f of [e, ...imports(read(e))]) {
      if (!reads.has(f) && read(f) !== null) { reads.set(f, 0); frontier.push(f); }
    }
  }
  for (let d = 1; d <= MAX_READS; d++) {
    const next = [];
    for (const f of frontier) {
      for (const r of mdRefs(read(f))) {
        if (!reads.has(r) && read(r) !== null) { reads.set(r, d); next.push(r); }
      }
    }
    frontier = next;
  }
  return { reads, entries };
}

/** Pure: an index is a pointer table; prose after the table, a long intro or too many rows fail. */
export function indexProblems(text) {
  const problems = [];
  const lines = String(text ?? '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n');
  let inTable = false;
  let seenTable = false;
  let intro = 0;
  let rows = 0;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const table = line.startsWith('|');
    if (table) {
      if (!inTable) { inTable = true; seenTable = true; return; } // the header row
      if (!/^\|[\s:|-]+\|?$/.test(line)) rows += 1;
      return;
    }
    inTable = false;
    if (!line || line.startsWith('#')) return;
    if (seenTable) {
      problems.push(`${INDEX}:${i + 1} is prose after the pointer table. An index routes and doesn't explain: ` +
        'move the text into the file the row points to.');
    } else intro += 1;
  });
  if (intro > INDEX_MAX_INTRO) {
    problems.push(`${INDEX} opens with ${intro} lines of prose (at most ${INDEX_MAX_INTRO}). ` +
      'Keep one short note on how to use the index; the content belongs in the files it points to.');
  }
  if (rows > INDEX_MAX_ROWS) {
    problems.push(`${INDEX} has ${rows} rows (about ${INDEX_MAX_ROWS} at most). The docs need boundaries: ` +
      'give an area its own index and point to that, instead of adding rows.');
  }
  return problems;
}

/** Pure: read(rel) → text or null; ledgers: the .scratch/<feature>/00-status.md files that exist. */
export function walkProblems(read, ledgers) {
  const { reads, entries } = walkReach(read);
  if (!entries.length) {
    return [`No entry file (${ENTRY_FILES.join(', ')}): a session with no memory has nowhere to start.`];
  }
  const problems = [];
  if (ledgers.length && !ledgers.some((l) => reads.has(l))) {
    problems.push(`None of the ${ledgers.length} task ledger(s) under .scratch/ is reachable from ${entries[0]} ` +
      `in ${MAX_READS} reads. Name the active one in CONTEXT.md ` +
      '("Active ledger: `.scratch/<feature>/00-status.md`") and keep CONTEXT.md in the entry file\'s ' +
      'authorities table. Fix it by pointing, not by explaining.');
  }
  const index = read(INDEX);
  if (index !== null) problems.push(...indexProblems(index));
  return problems;
}

/** Pure: {term → [{file, line}]} for bold terms at line start, outside code fences and Keel's blocks. */
export function definitions(files) {
  const defs = new Map();
  for (const [file, text] of Object.entries(files)) {
    let fenced = false;
    const kept = stripManagedBlocks(text).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
    kept.split('\n').forEach((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
      if (fenced) return;
      const m = line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?\*\*([^*\n]+?)\*\*(\s*[:—–]|\s+-\s)?/);
      if (!m || (!m[2] && !m[1].trim().endsWith(':'))) return;
      const term = m[1].replace(/[:\s]+$/, '').replace(/\s+/g, ' ').trim();
      const key = term.toLowerCase();
      if (!term || term.length > 60 || /[<>]/.test(term) || LABELS.has(key)) return;
      if (!defs.has(key)) defs.set(key, { term, where: [] });
      defs.get(key).where.push({ file, line: i + 1 });
    });
  }
  return defs;
}

/** Pure: files {name: text} → one problem per term defined in more than one file. */
export function dupeProblems(files) {
  const problems = [];
  for (const { term, where } of definitions(files).values()) {
    const inFiles = [...new Set(where.map((w) => w.file))];
    if (inFiles.length < 2) continue;
    const at = inFiles.map((f) => `${f}:${where.find((w) => w.file === f).line}`);
    problems.push(`"${term}" is defined in ${at.join(' and ')}. One fact, one home: keep the definition in one ` +
      'file and point to it from the other, so the two copies cannot drift apart.');
  }
  return problems;
}

const readRel = (root) => (rel) => {
  try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; }
};

function ledgersIn(root) {
  try {
    return fs.readdirSync(path.join(root, '.scratch'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, '.scratch', d.name, '00-status.md')))
      .map((d) => `.scratch/${d.name}/00-status.md`);
  } catch { return []; }
}

/** keel-ci.mjs walk|dupes: print findings; exit 1 only in fail mode. */
export function main(cmd, mode, root = process.cwd()) {
  const read = readRel(root);
  let problems;
  if (cmd === 'walk') problems = walkProblems(read, ledgersIn(root));
  else {
    const files = {};
    for (const f of FACT_FILES) { const t = read(f); if (t !== null) files[f] = t; }
    problems = dupeProblems(files);
  }
  if (!problems.length) {
    console.log(cmd === 'walk'
      ? `A session with no memory reaches the task in ${MAX_READS} reads or fewer; the index is a pointer table.`
      : 'Each term is defined in one file.');
    return;
  }
  if (mode === 'fail') fail(problems.join('\n'));
  for (const p of problems) console.log(`::warning::${p}`);
}
