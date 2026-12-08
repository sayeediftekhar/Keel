# Keel v3 — decision log (brainstorm, 2026-10-10)

Nothing implemented. Decisions taken by Sayeed during the brainstorm session.

| # | Decision | Implication |
|---|---|---|
| D1 | Human merges only HEAVY work | LIGHT auto-merges on green required checks |
| D2 | Merge both Keels | Card-set governance (route/laws/spec/verify-fact/review/tdd/agent-security/performance/design/handoff/away) + Model B lane routing |
| D3 | One plugin | Keel + lean-context + builder-stack ship as one installable, one version, pinned per project |
| D4 | Agent gets its own GitHub identity | Bot/App pushes + opens PRs; Sayeed approves HEAVY; enforce via path-based CODEOWNERS or a rigor status check |
| D5 | Agents run live migrations with permission, batch-authorized | Approval = named batch of migration files + content hashes + target + expiry; PreToolUse hook on the migration tool (MCP or shell) checks hash/order/expiry + test-DB-first + backup/rollback; receipt in ledger |
| D6 | LIGHT work: no confirmation stop | Agent records LIGHT + scan, proceeds, auto-merges on green; LIGHT calls auditable later |
| D7 | Surfaces: card-set definitions + two extras | 5 = agent consumes untrusted input and can act; 7 = hot path/large data; ADD "unattended execution" and "environment points at live" |
| D8 | Keep only upstreams actually used | Pinned by commit in a lockfile; needs usage evidence first |

Guiding principle (Sayeed): as safe as possible without costing disproportionate human time —
spend human attention only where it buys safety; batch it.

Evidence base: read-only audits of three private projects (reports kept private)
+ read of lean-context and builder-stack.

## Strategy decisions (later in session)

| # | Decision | Implication |
|---|---|---|
| D9 | Keel v3 is a public product | Open source, Claude plugin directory listing, KeelBench results published; signed releases + reviewed PRs (it ships agent instructions to strangers) |
| D10 | Milestone 1 = policy compiler + `keel doctor` | One `keel.policy.yaml` compiled to hooks (Bash + MCP), CI, CODEOWNERS, branch-protection settings, deny-lists; doctor proves each gate blocks by planting violations |
| D11 | Hard token budget for the core | Always-on context ceiling checked in CI; lanes opt-in; prune unused skills each release |

Positioning: Keel = the control plane above Claude Code built-ins and upstream packs —
decides what may happen, enforces it, records it, learns from it. "Strongest" is measured by
KeelBench (red-team block rate, erosion over iterations, portfolio audit deltas, human minutes per change).

## M1 spec decisions

| # | Decision | Implication |
|---|---|---|
| D12 | Policy file is JSON + published JSON Schema | `keel.policy.json`; zero-dependency parsing in hooks (supersedes the `.yaml` name in D10) |
| D13 | Gate scripts are dependency-free Node scripts | Revisit Claude Code mods once they mature |
| D14 | Keel v3 lives in this repo | Lands as a new major version; Model B layout migrates in place |
| D15 | Agent identity is a GitHub App | Fine-grained per-repo permissions, short-lived tokens, never a repo admin |

## D2 applied (2026-10-17)

| # | Decision | Implication |
|---|---|---|
| D2a | Who decides rigor: the agent records FAST and proceeds; HEAVY is the human's to confirm, and only the human may downgrade | keel-v2 §0, §2.1. The card-set's model, as HARNESS-OVERLAP §5 recommended; D6 kept |
| D2b | How work ends: FAST → PR with the rigor record, auto-merge on green; HEAVY → PR, the approver reviews on GitHub, auto-merge completes it; deploys/sends/live migrations stay human (batch or explicit go) | keel-v2 §1.4, §2.4-2.5; keel-dev Ship gate. Depends on the *Standing authorization* block `keel init` writes; without it the router falls back to "stop on the branch, the human commits" |
| D2c | Eleven surfaces (D7) are the routing truth in LAWS.md; surface 5 is the agent surface, 10 unattended execution, 11 environment points at live | Routing eval has H5/H10/H11; `keel.policy.json` → `surfaces` maps them to paths |
| D2d | Lane names stay (`keel-dev`, …); FAST keeps its name, LIGHT is the policy/CI spelling (`keel-rigor` accepts both) | No rename churn across projects; one lane, two spellings |

*Applied from the recorded recommendations (HARNESS-OVERLAP §5/§7, D1, D6, D7); confirmed by Sayeed 2026-10-17.*

## Upstream decisions

| # | Decision | Implication |
|---|---|---|
| D16 | Add supabase/agent-skills as a pinned, opt-in stack upstream | Pinned to c9be0e9; installed only on Supabase/Postgres projects; keel-dev and keel-secure name it explicitly (its own evals show ~60% auto-activation); Keel's gates still govern live data. Prompted the `supabase db query` gate. |

## Quality floor (2026-10-18)

The gates hard-enforce agent *safety*; code quality, architecture and app security were only
shaped by skills, and the same day's review found bugs Keel's own model review and 366 tests
missed. A floor that CI runs is the check a model can't talk past.

| # | Decision | Implication |
|---|---|---|
| D17 | `keel.policy.json` gains a `quality` section; the compiled `keel-checks` job runs it **after** the project's own `backPressure` ladder. Each check has `mode: fail \| warn \| off` (`warn` = the step runs with `continue-on-error`) and anything it installs is pinned to an exact version | Defaults give every governed project a dependency audit and a diff secret scan with no setup; turning one off is a policy edit, so a governance PR the approver merges |
| D17a | **audit** — default `fail` at `level: high`. The command follows the lockfile: npm → `npm audit --audit-level=high`, pnpm → `pnpm audit --audit-level high`, Yarn Berry → `yarn npm audit --all --recursive --severity high`, Yarn classic → `yarn audit` with its exit bitmask cut at the level. Other stacks set `quality.audit.command`; with neither, the step warns and `keel compile` says so | Dev dependencies count (CI tooling is attack surface). A project adopting Keel with known high advisories goes red until it upgrades or the approver sets `warn` (since D23: or lists a reviewed exception in `quality.audit.allow`) |
| D17b | **secrets** — default `fail`, engine `builtin`: `keel-ci.mjs secrets` scans the **added lines** of the diff (PR: base...head; push: before..sha; first push: the whole tree) for the same shapes as the write-time secrets gate (`SECRET_LITERAL`, kept identical by a test). Exceptions are policy globs (`quality.secrets.allowPaths`), never inline markers the agent could type. Opt-in engine `gitleaks` downloads gitleaks 8.30.1 checked against a pinned sha256 (overriding the version requires the matching sha256) | Zero install, no network for the default; the log shows file:line and an 8-character prefix, never the value. gitleaks buys broader rules at a download per run |
| D17c | **sast** — semgrep, **opt-in** (`off` by default: ~1 min install per run). Pinned twice: `semgrep==1.178.0` via `pipx run`, and the rules from `semgrep/semgrep-rules` fetched at commit `a84ff9c…` (content-addressed, not the moving registry). Rule directories follow the detected stack (or `quality.sast.rules`); a project's own `.semgrep.yml` / `.semgrep/` is added. PRs scan with `--baseline-commit`, so only new findings fail | Legacy findings don't block adoption; new ones do. Registry packs (`p/…`) are deliberately not the default because they can change under a pinned version |
| D17d | **architecture** — dependency-cruiser 18.4.0 with the project's own config (`.dependency-cruiser.{js,cjs,mjs,json}`), detected at compile time, so deleting the config fails CI rather than silently skipping. No config → `keel compile` notes it and the step prints a notice | Keel doesn't invent architecture rules; it enforces the ones the project wrote. Projects that want the rules agent-proof add the config to `governancePaths` |
| D18 | `keel-rigor` checks a HEAVY PR's **threat model**: the feature ledger (`<ledger.dir>/<slug>/00-status.md`, slug from a `Feature: <slug>` line in the PR body, else a ledger path the body names, else the longest ledger slug in the branch name) must sit beside a `spec.md` with a non-empty §Threat model. `quality.threatModel.mode`: `warn` (default), `fail` (opt-in), `off`. Separate from the approval check: an approved HEAVY PR still fails in `fail` mode | G2's content becomes a CI fact, not a skill's hope. `fail` also covers governance-only HEAVY PRs, which then need a ledger + spec too; that is why it is opt-in |
| D19 | keel-dev's Ship checklist makes the built-in `/code-review` bug pass **required** next to the two-axis review | Two different axes: Pocock's review checks standards and spec; the built-in hunts correctness bugs. The review that found four missed bugs was the second kind |

Existing projects: the policy lock now carries `quality`, so after upgrading the plugin run
`keel compile` once and merge the result (as with the ledger gate).

## One plugin: context discipline, architecture layer, clean-code limits (2026-10-18)

D3 said Keel, lean-context and builder-stack ship as one plugin; it was never done. The
2026-10-18 audit found Keel enforcing lean-context's harness half (gates in hooks, least
privilege, approvals, `keel doctor`) while breaking its context half: `keel init` wrote the
whole router and LAWS (263 lines, 14.8k characters, ~5.1k tokens est.) into every project's always-on
`CLAUDE.md`, against a Tier-1 budget of ~80 lines / ~1.5k tokens. Nothing in CI measured code
cleanliness, and Keel's own `gates.mjs` was 766 lines with 102 lines over 120 characters.
(Numbering: D17–D19 are the quality floor (PR #13); PR #12's decision, drafted as D17, is D21.)

| # | Decision | Implication |
|---|---|---|
| D20 | Keel absorbs lean-context's context discipline and builder-stack's architecture layer, and adds mechanical clean-code limits to the compiled CI, **on the condition that shipping speed is kept**: FAST work must feel unchanged | lean-context's standalone plugin and commit gate retire (PR body says how); builder-stack stays the source of its templates and framework, copied verbatim with provenance |
| D20a | **Tier 1 is a thin router.** `keel init` writes the lane rule, the eleven surface names, the FAST/HEAVY record lines, the invariants by name, an authorities index, a truth-order line (live > code > docs) and one `@docs/INDEX.md` import. Budget: the Keel-written `CLAUDE.md` plus its import ≤ 80 lines and ≤ 1.5k tokens (est.), asserted by `init.test.mjs`. LAWS (definitions, layers, tripwires) and the full router move verbatim to the model-invoked `keel-v2` skill | Measured on a fresh repo (estimates; no API key was available for count_tokens): `CLAUDE.md` 263 → 54 lines, ~5,107 → ~1,242 tokens; with the imported `docs/INDEX.md`, 65 lines and ~1,451. Every session stops paying ~3.9k tokens (est.) for rules most tasks never read; the definitions load when a surface might be yes, before a plan and before a review. `install.sh arbiter` (the submodule layout) still writes the full block |
| D20b | **Token numbers are labeled.** `keel-ci.mjs budget` replaces chars/4 with a conservative heuristic (every word by length, every symbol, newline and indent run; ~1.4× chars/4 on Keel's own docs) and prints "est."; numbers are only called measured when they come from the count_tokens API. `budget.alwaysOnTokens` defaults to 2000; with the default, overage warns (`budget.mode: warn`); a project that sets the number itself keeps the old failing behavior | lean-context PLAYBOOK §6: chars/4 undercounted by 65%. A real default means every project gets the signal; warn-by-default means adopting Keel doesn't turn a big existing `CLAUDE.md` red on day one |
| D20c | **lean-context's habits ship as files and a skill.** `keel init` scaffolds `docs/INDEX.md` (pointer table only); the model-invoked `doc-sync` skill runs the lesson / history / state test, drains to numeric budgets, writes the handoff, and runs before the window degrades (DIRECTIVE §5, PLAYBOOK §3, §7) | Tier 2 costs a description line, not a document; history moves to `docs/HISTORY.md` receipts instead of rotting in `CONTEXT.md` |
| D20d | **builder-stack's layer ships too.** `keel init` scaffolds `docs/ARCHITECTURE.md` (load-bearing pieces, a module map with a Path column, one-sentence jobs and stable/volatile, sequencing with Phase 0), `LEARNINGS.md` (Trap → Rule → Why, seeded with L1/L2) and `LAWS.md` (the project's own Iron Laws). `docs/SYSTEMS_THINKING_FRAMEWORK.md` is an on-demand reference; keel-dev's G1/G2 walk the seven rungs for HEAVY features only; Ship (HEAVY) and retro run the three feedback signals and file each hit as its own ticket | FAST never walks the rungs or writes signal lines; HEAVY pays a few lines of spec it mostly wrote anyway |
| D20e | **Clean-code limits in the compiled CI** (`quality.limits`): file length 400, function length 80, line length 120, cyclomatic complexity 15, module boundaries; one step in `keel-checks`, `keel-ci.mjs limits`. Speed rules, enforced in code: **(a)** only files the PR changes are checked, never the whole repo; **(b)** a ratchet: a changed file may not get worse than its base version and a new file meets the caps — a file over the length cap may not grow, no new over-long line, no function newly over the length or complexity cap or bigger than it was, no new boundary violation. Code the PR only moves keeps its old measure (a line or function, matched by name or first line, that already existed anywhere in the PR's base), so splitting a big file never fails; **(c)** formatting is never a CI failure: the project's formatter (detected, or `quality.limits.formatter`) runs on every agent write through a PostToolUse hook; **(d)** every limit ships in `warn`; `quality.limits.mode` or a per-limit `{max, mode}` switches to `fail`; **(e)** with a module map in `docs/ARCHITECTURE.md`, `keel compile` writes `.keel/ci/modules.json` and a stable module may not import a volatile one (relative imports in JS/TS); **(f)** the step adds seconds: it needs no install unless JS/TS files changed and the project has no ESLint ≥ 9 (then the pinned `eslint@9.39.5`), and semgrep and dependency-cruiser stay opt-in (D17c/D17d) | Function length and complexity use ESLint's built-in `max-lines-per-function` and `complexity`; `keel compile` also writes `.keel/ci/eslint.limits.mjs` (all four built-in rules) for the project's own `eslint.config.*` to extend. Non-JS files get the language-neutral line and file-length ratchet. Legacy debt never blocks a PR that doesn't touch it, and a PR that touches it can't add to it. Known trade-off: rewrapping a long function to the line cap adds lines to it, so a pure reflow of an already-long function is flagged; split the function in that PR, or set `functionLines` to `warn` |
| D20f | **Keel meets its own bar.** `plugin/lib/gates.mjs` splits into one module per gate (bash dispatch, governance, ledger, secrets, migration + SQL, push, merge, deploy, MCP) behind the same `decide()`; every line in `plugin/**/*.mjs` is ≤ 120 characters; the full suite passed unchanged before and after. Keel's CI runs `keel-ci.mjs limits --mode=fail` | Landed as its own PR first (refactor only), so the behavior diff and the formatting diff are reviewable apart. Remaining debt the ratchet now holds in place (none may grow): `doctor.mjs` 426 lines, `shell.mjs` `tokenize` 149 and `unwrap` 118 lines, `doctor.mjs` `plantedCases` 112, `policy.mjs` `normalizePolicy` ~100, `push.mjs` `pushBash` 83, `compile.mjs` `renderWorkflow` 81; and the gate functions over complexity 15 (`secretsBash`, `governanceTargets`, `classifyMigrationCommand`, …). The quality floor moved from `compile.mjs` (491 lines) to `quality.mjs`, so `compile.mjs` is under the cap again |

Existing projects: re-run `keel init` (it replaces the managed block in place and scaffolds only
missing files), then `keel compile` once and merge the result: the lock now carries
`quality.limits`, `budget.mode` and the detected `formatter`, and `.keel/ci/` gains `limits.mjs`,
`eslint.limits.mjs` (JS/TS projects) and `modules.json` (once the module map is filled in).

## Self-authored HEAVY work (2026-10-18)

Found while piloting on a real repo (sugabalance-website PR #22, authored by
the approver): GitHub does not let a user approve their own pull request, so a
HEAVY PR the approver authors can never get the approver's APPROVED review.
`keel-rigor` stayed red by design; the PR merged only because the ruleset was
not yet enforced (private repo, GitHub Free). With the ruleset active and
`bypass_actors` empty, nobody could have merged it — including every
governance PR, which §1.4 of the guide tells the approver to author and merge.

| # | Decision | Implication |
|---|---|---|
| D21 | A HEAVY PR **authored by the approver** passes `keel-rigor` without a review; the author's own review is the approval | `rigorVerdict` reads the PR author (`PR_AUTHOR` ← `github.event.pull_request.user.login`, a new env var in the compiled workflow) and passes HEAVY when it equals `approver.github` (case-insensitive). Any other author — the agent's identity above all — still waits for the approver's APPROVED review. **Loss:** nobody but the author reviews the approver's HEAVY work; that is the same person who would have approved it. Projects compiled before this need `keel compile` again. |

**Invariant kept:** an agent never counts as the approver. Policy validation
already refuses `agentIdentity.github == approver.github`; it now compares
case-insensitively (GitHub logins are), and the verdict refuses the exemption
when the two logins coincide anyway. So the exemption is reachable only by the
human's own account. If an agent runs on the approver's token (cloud session
before the GitHub App is wired), Keel cannot tell them apart at any layer —
`keel doctor` reports the identity as unproven until D15 is done, and the
guide now says so instead of claiming `keel-rigor` still separates them.

**Rejected:**
- *(b) a second approver list* — does not help the main case, a solo
  maintainer, and adds policy surface for a problem GitHub creates.
- *the agent approves on the human's behalf* — the merge gate blocks
  `gh pr review --approve` on purpose; an approval from the agent's shell
  would pass as the human's review.
- *keep `keel-rigor` strict and let the approver merge via a ruleset bypass* —
  same number of human acts, but every governance PR then shows a red
  required check and a logged rule bypass, and it needs a ruleset change
  (a `RepositoryRole` admin bypass actor in `pull_request` mode) that cannot
  be verified from a GitHub Free private repo.

**Verified (2026-10-18, session laughing-chatterjee, throwaway public repo
`keel-ruleset-probe`, the compiled ruleset applied as-is, PRs authored by the
sole code owner):** `require_code_owner_review: true` at
`required_approving_review_count: 0` does **not** block the owner's own
danger-path PR. The GitHub layer was blocking, but for another reason —
see D22. The admin bypass fallback is therefore not adopted (the API does
accept `{actor_id: 5, actor_type: RepositoryRole, bypass_mode: pull_request}`
on a user-owned repo; whether the merge box then offers the owner a bypass
merge was not checked, and it would not have helped LIGHT auto-merge anyway).

## Last-push approval blocks everything (2026-10-18)

Same probe, isolating the two review parameters with the status-check rule
removed (two PRs by the owner: one on a CODEOWNERS path, one not):

| `require_code_owner_review` | `require_last_push_approval` | owned-path PR | plain PR |
|---|---|---|---|
| true | true (as compiled before D22) | BLOCKED | BLOCKED |
| true | false | CLEAN | CLEAN |
| false | true | BLOCKED | BLOCKED |
| false | false | CLEAN | CLEAN |

`reviewDecision` was null throughout: GitHub asks for no review, yet the
last-push rule blocks. With it on, nothing merges — not the approver's own
governance PRs, and not the agent's LIGHT PRs that D1/D6 say auto-merge on
green (an agent-authored PR would need a human approval of its last push).

| # | Decision | Implication |
|---|---|---|
| D22 | The compiled ruleset sets `require_last_push_approval: false` | What the setting guarded is covered elsewhere: `dismiss_stale_reviews_on_push: true` drops an approval when new commits land, and `keel-rigor` re-runs on every `synchronize` and reads the reviews again. `keel doctor` reports a ruleset that still sets it (or that has any bypass actor) as **BROKEN** with the `gh api -X PUT …/rulesets/<id>` call that fixes it, instead of lumping it with "missing". Projects whose ruleset was applied before this must re-apply `.keel/github-ruleset.json` with that PUT. |

**Still open:** whether GitHub enforces code-owner review at count 0 for a
*non-owner* author (the agent). The probe had one account, so it could not
tell "the owner's own review is implied" from "the rule is inert at count 0".
Keel does not depend on the answer: `keel-rigor` is a required check and
refuses a HEAVY PR by any other author until the approver's APPROVED review
exists. Verify when the GitHub App identity (D15) is wired.

## Reviewed audit exceptions (2026-10-18)

D17a fails the build on any high advisory, dev dependencies included, and the
only ways out were `quality.audit.mode: warn` (which hides every advisory) or a
custom `quality.audit.command`. The pilot (sugabalance-website, PR #23) hit
GHSA-vfj7-8cjw-p6xm: braces ≤ 3.0.3, no fixed version published, reached only
through `eslint-config-next`'s lint tooling. Every npm project using
`eslint-config-next` hits it. The pilot solved it with its own script
(`scripts/audit-high.mjs` plus `audit-allowlist.json`, both added to
`governancePaths`); D23 builds that into Keel.

| # | Decision | Implication |
|---|---|---|
| D23 | **Audit exceptions are policy.** `quality.audit.allow` lists `{id, reason, reviewBy}` in `keel.policy.json`: a GHSA id, why it doesn't apply or can't be fixed yet, and a date (`YYYY-MM-DD`). `normalizePolicy` checks each entry: a GHSA id (every npm-registry advisory has one; CVE and numeric npm ids are refused), listed once, a non-blank reason, a real calendar date, no other keys. The compiled audit step is `node .keel/ci/keel-ci.mjs audit <npm\|pnpm\|yarn\|yarn-berry>`, which runs the package manager's audit as JSON (`npm audit --json --include=dev --include=optional --include=peer`, `pnpm audit --json`, `yarn audit --json`, `yarn npm audit --all --recursive --json`) and judges it in `.keel/ci/audit.mjs`: an advisory at `level` or above **fails** unless an entry allows it; an entry whose `reviewBy` has passed (UTC) **fails** while its advisory is still reported; an entry no longer reported at the level **warns** ("remove it"); each allowed advisory prints a `::notice::` with its reason on every run. Output that isn't the expected JSON, or a non-zero exit with no advisories, fails. A severity Keel doesn't know counts as critical. `quality.audit.command` still replaces all of it (`keel compile` notes that the exceptions then don't apply) | Same as the secrets floor (D17b): exceptions are policy, never inline markers or project files the agent could edit; `keel.policy.json` is already a governance path, so only the approver adds or renews one, and the PR doing it is HEAVY. Expiry makes every exception come back for review. The step name shows the count (`quality / dependency audit (npm, high+, 1 allowed)`). Projects drop their own audit scripts. |

**Also closed:** `npm audit` reads `omit` from the project's `.npmrc`, so an
`omit=dev` line there (not a governance path) silently dropped dev
dependencies from D17a's audit. The JSON command passes `--include=dev`
(checked on npm 10.9). All four JSON shapes were captured from real runs on
2026-10-18 (npm 10.9, pnpm 11.5, Yarn 1.22, 3.8 and 4.5) and the fixtures in
`plugin/test/audit.test.mjs` are trimmed from them.

**No lock churn:** a policy without exceptions normalizes exactly as before
(`allow` appears in the lock only when non-empty), so upgrading Keel does not
break existing locks. Projects pick up the new step with `keel compile`.

**Rejected:**
- *a separate `audit-allowlist.json`* (the pilot's layout) — a second
  governance file every project must remember to list in `governancePaths`;
  the policy file already is one, and `normalizePolicy` validates it at compile
  time instead of in CI.
- *a maximum `reviewBy` horizon* — the approver sets the date; a cap would
  only make them renew without new information. Revisit if exceptions start
  carrying far-future dates.
- *failing on an expired entry whose advisory is gone* — it allows nothing, so
  it warns like any other unused entry; failing would turn every PR red for a
  cleanup.

**Not covered:** package managers' own ignore lists (pnpm's
`auditConfig.ignoreGhsas` / `ignoreCves`, Yarn 4's `npmAuditIgnoreAdvisories`)
filter advisories before Keel sees them, and they live in files that are not
governance paths by default. Add those files to `governancePaths`.

## Walk test and one home per fact (2026-12-05)

A review of ICM (`RinDig/icm-architect`, a context-layout method) against Keel
found that Keel already budgets always-on context (D20a, D20b) and already
separates stable rules from per-task state (`.scratch/<feature>/`). It does not
check two things ICM makes testable. First, the *walk test*: an agent with no
memory must find where it is and where the current task lives from the files
alone. Second, *one home per fact*: Keel states the rule (DESIGN.md, the
CONTEXT.md template) but nothing catches a term defined in two files. The
review that prompted this cites a near-miss where two docs drifted between
paisa and taka.

| # | Decision | Implication |
|---|---|---|
| D24 | **`keel-ci.mjs walk` and `dupes`, warn by default** (`ci.walk`, `ci.dupes`: `warn` \| `fail`), in `.keel/ci/docs.mjs`, compiled into keel-checks after `phantom`. **walk:** from the entry file (`CLAUDE.md`, `.claude/CLAUDE.md` or `AGENTS.md`; it and its `@` imports cost no read), following the Markdown paths each doc names, at least one `.scratch/<feature>/00-status.md` is reached within two reads (Tier 1's authorities table → `CONTEXT.md` → its `Active ledger:` line). `docs/INDEX.md` stays a pointer table: no prose after the table, at most 5 lines of intro, about 30 rows. **dupes:** a term in bold at the start of a line, followed by `:` or a dash (`**Term** — …`, `- **Term**: …`, `1. **Term:** …`), is a definition; one defined in two of `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md`, `CONTEXT.md`, `LAWS.md` and `GLOSSARY.md` is a finding naming both lines. Code fences, HTML comments, Keel's managed blocks, `<placeholder>` terms and a few line labels (`Why`, `Rule`, `Trap`, `Status`, …) are skipped | A fresh `keel init` scaffold passes both (tested). Warn first, like `phantom`: neither rule has run on a real project yet, so a false positive must not turn an upgrading project's CI red. A project that trusts them sets `fail`. A failure is fixed by pointing or moving, never by adding explanation. |

**Correction (2026-12-08), no lock churn.** As first merged (3.0.0-alpha.5), `normalizePolicy`
wrote `ci.walk: "warn"` and `ci.dupes: "warn"` into every policy. The lock stores a hash of the
normalized policy, so every lock compiled before alpha.5 failed `loadLock` ("keel.policy.json
changed since the lock was built"), and its gates ran in strict fallback mode until someone ran
`keel compile`, a HEAVY governance PR. Both modes now enter the normalized policy only when the
project sets them, like D23's `allow` and D26's `checksOn`; `keel-ci.mjs` reads an absent mode as
`warn`. A test pins the hash `normalizePolicy(BASE_POLICY)` had in alpha.4, so the next default
that would change every lock fails CI and needs its own decision.

**Not adopted from ICM:** prose gates (Keel's gates are hooks and deny rules),
a human stop after every step (graduated rigor and away mode instead), ICM as
orchestration, and per-layer token numbers stricter than D20a's measured
Tier 1 (300–800 tokens for the entry file would reopen D20a).

**Still open:** run both checks on a real project (Saela first). If neither
catches anything real there, remove them. Candidates that wait on that run:
an `INDEX.md` generated from frontmatter, change-impact cards beside the code
for the L1 router (blast radius as a lookup), and exact input paths in specs.
The last conflicts with the ticket rule "no stale file paths in tickets"
(`conventions/tickets-and-context.md`), so it would need that rule changed
deliberately.

## System design framework (2026-12-07)

The seven rungs (D20d) shape the code: boundaries, contracts, coupling. Nothing in Keel asked about
the shape of the running system or the correctness of its data. No file recorded expected load, so
"add a cache", "split this into a service" or "put a load balancer in front" had no figure to be
judged against and no default to fall back on. The spec's *State & schema* and *Failure modes*
headings (conventions §4) had no questions behind them: nothing asked what happens when two
requests overlap, when one is sent twice, or when old and new code exchange data mid-deploy.

| # | Decision | Implication |
|---|---|---|
| D25 | **`docs/SYSTEM_DESIGN_FRAMEWORK.md`, an on-demand reference authored in Keel.** Numbers first (load figures, percentiles, availability); two ladders with a default and a move-up trigger per rung (app tier A0-A3, data tier D0-D6); one system of record per fact, every other copy derived by one path; protections for read-decide-write, cross-row rules and repeated requests; timeouts, queue bounds and re-runnable jobs; compatibility across a deploy; verification; and a decision line with a revisit trigger. keel-dev loads parts 1-3 and 9 at G1 and parts 4-7 at G2 for HEAVY features, and parts 1-3 before any change that adds a deployable, a datastore, a second copy of data, a queue, a scheduled job or a network hop. `keel init` scaffolds a *System shape* section in `docs/ARCHITECTURE.md`, and the coding-standards template gains seven *Data and concurrency* rules that `mattpocock-skills:code-review` reads on every diff | Nothing is added to always-on context, no skill is added, and the router, `LAWS.md` and the eleven surfaces are unchanged: a shape decision is not a danger surface, so the trigger loads the doc without changing the lane. HEAVY specs gain a few lines under headings they already had. The doc is about 350 lines, so a gate reads only the parts it names. Existing projects get the new template sections only in files `keel init` has not yet scaffolded; add *System shape* and *Data and concurrency* by hand from the templates |

**Sources and what was checked.** Parts 1 to 9 are distilled from Kleppmann, *Designing
Data-Intensive Applications* (2017), in Keel's own wording, and were checked against the full text.
The closing *Beyond the book* section (when to split a service, circuit breakers, availability
targets, estimation) is from general knowledge of six other titles and was not checked against
them; the doc says so in its heading and a test keeps that label in place.

**Why a doc and not a skill.** A skill's description is paid for in every session, and this
knowledge is used at two gates. The seven rungs set the precedent (D20d): a reference file, loaded
by the conductor at the gate that needs it.

**Why prose is not the whole of it.** Quality prompts do not slow erosion (DESIGN.md, the
SlopCodeBench finding). So every part ends in a *Done when* line that names an artifact a human
approves at G1 or G2, the load figures and rungs live in a scaffolded file, and the rules that can
be checked on a diff are in `CODING_STANDARDS.md`, where the review reads them.

**Not adopted:** a twelfth danger surface for system shape (it would make every cache or worker
HEAVY and would edit the router, `LAWS.md`, the Tier-1 block and the policy code); editing the
seven-rung doc (it is verbatim from builder-stack); storage-engine internals, consensus algorithms
and batch join algorithms from the book (the platform decides those).

## keel-checks on code changes only (2026-10-27)

`keel.yml` runs `keel-checks` (install, the ladder, the quality floor: the
expensive job) on every event `keel-rigor` needs: PR opened, synchronize,
reopened and **edited**, every review, and every push to a protected branch.
A PR body edit or an approval re-ran the whole ladder on unchanged code. A
pilot (tj-web) ran out of GitHub Actions minutes and hand-trimmed `keel.yml`;
`keel compile` hard-coded `on:`, so `keel doctor` flagged the drift and any
recompile undid it. D26 makes the trim a policy option. (Written as D24 on
2026-10-27; renumbered D26 because D24 and D25 were taken while this PR was open.)

| # | Decision | Implication |
|---|---|---|
| D26 | **`ci.checksOn`: `all` (default) or `code-changes`.** `all` compiles exactly as before. `code-changes` moves the `keel-checks` job, byte-identical, into `.github/workflows/keel-checks.yml`, triggered only by `pull_request` opened, synchronize, reopened, with its own concurrency group (`keel-checks-<ref>`). `keel.yml` keeps `keel-rigor` on every event it had. `keel-checks.yml` joins the governance paths (deny rule, CODEOWNERS, governance gate) only when split; `keel doctor` checks it as `checks-workflow`, and reports a leftover one as BROKEN when the policy is `all` (`keel compile` notes it too) | The ruleset is unchanged: both required contexts still exist, and a body edit or review leaves the last `keel-checks` result standing. No `keel-checks` on pushes to protected branches in `code-changes` mode: the PR ran it before merge, and a project wanting a main-branch run keeps its own CI there. **No lock churn:** `checksOn` appears in the lock only when `code-changes`. |

**Rejected:**
- *a job-level `if:` on `keel-checks` in `keel.yml`* — the workflow shares one
  concurrency group with `cancel-in-progress`, so a body edit would cancel a
  running `keel-checks`, and the edit's run reports it "skipped", which
  replaces the real result on the PR (and a skipped required check passes).
- *a free-form list of trigger events* — every list but these two either
  re-runs the ladder on unchanged code or skips `keel-rigor` on an event it
  needs; an enum keeps the policy reviewable.

## Checks the agent can't weaken (2026-12-08)

A review of ECC (`affaan-m/ecc`, an agent-harness toolkit) found a guardrail
Keel lacked: its `config-protection` hook stops an agent editing an existing
linter or formatter config, because agents loosen a rule to get green instead
of fixing the code. In Keel the limits ratchet's own config is governed
(`.keel/ci/**`), but a project's `eslint.config.js` is not, so an agent could
turn a rule off and still pass `keel-checks`.

| # | Decision | Implication |
|---|---|---|
| D27 | **The `check-config` gate.** It blocks Edit/Write/MultiEdit/NotebookEdit and shell writes (redirections, `tee`, `sed -i`, `cp`/`mv` onto, `rm`, `truncate`, `git rm`, …, the governance gate's target parser) on an **existing** file matching `gates.checkConfig.paths`, default: ESLint, Prettier, Biome, Stylelint and Ruff config and ignore files at any depth (ECC's list, with config extensions only, so `eslint.config.notes.md` is not one). Creating a file weakens a check too when it is an **ignore file**, or a config **beside or below one of the same tool** (it overrides it), so both are blocked; a first config for a tool is setup and passes. Symlinks are resolved and case is ignored, as in the governance gate. `gates.checkConfig` (`mode: block \| off`, `paths`) enters the lock **only when set**; absent means on with the default list, so it reaches existing projects on upgrade without changing their locks. `keel doctor` plants an edit, a `sed -i`, a nested override and an ignore file against a root config the project has (allowed twins: a first config for a tool the project doesn't use, and a source edit); with no config there is nothing to prove and no line | The agent fixes the flagged code or asks; the approver changes a config in a PR. Not caught, as with the governance gate: a tree-level delete (`rm -r apps/web`) that takes a config with it, and an interpreter writing the file (`node -e`, `python -c`). Inline disable comments (`// eslint-disable-next-line`) are out of scope: they show in the diff, where review reads them. `tsconfig.json`, `pyproject.toml` and test-runner configs are not on the default list (they hold much more than check rules); a project adds them through `paths`. |

**Rejected:** governing these files (adding them to `governancePaths`): that
would also block creating a config and route every lint-config change through
CODEOWNERS; a nudge at the agent is what this needs.


## Workflows that run untrusted code (2026-12-08)

A review of ECC (`affaan-m/ecc`, an agent-harness toolkit) found a CI check
Keel lacked: ECC's
`validate-workflow-security.js` rejects workflows that hand a pull request's
code or text to a job holding secrets. Keel compiles its own `keel.yml` safely
(the PR body reaches `keel-rigor` through `env:`), but never looked at a
project's other workflows, where one `pull_request_target` job can leak every
secret to a fork.

| # | Decision | Implication |
|---|---|---|
| D28 | **`keel-ci.mjs workflows`, warn by default** (`ci.workflows`: `warn` \| `fail`, in the lock only when set), in `.keel/ci/workflows.mjs`, compiled into `keel-rigor` after `dupes`. It reads every `.github/workflows/*.yml` as text and flags, with file and line: **untrusted-checkout**, `pull_request_target` or `workflow_run` with an `actions/checkout` step whose ref is the PR's head (ref, sha, repository) or a `refs/pull/…` ref; **write-all**, `permissions: write-all`; **script-injection**, attacker-controlled event text (issue, PR, discussion, comment and review titles and bodies, `head_ref`, head labels, commit messages and authors, page names) expanded with `${{ }}` inside a `run:` script. Keel's own CI runs it in fail mode (`node plugin/ci/workflows.mjs --mode=fail`) | A finding is fixed by passing the value through `env:` and quoting `"$VAR"`, by using `pull_request`, or by naming the scopes a job needs. Text matching, not a YAML parser: no dependency to install, and the step parser is line-based, so an unusual layout can hide a step (warn first for that reason). Checked clean on Keel's workflow and on ECC's 15. |

**Not adopted from ECC's validator:** its `npm ci --ignore-scripts` and
`persist-credentials` rules: they are hardening choices with real costs (some
packages need install scripts), not a leak in themselves.

## Surface tripwire (2026-12-08)

A design note (`docs/v3/FACT-GATE.md`) weighed an ECC-style fact gate on danger
paths and recommended against it: ECC's own pilot measured no outcome change at
about 45% more turns, and Keel's G1/G2 and verify-fact already demand those
facts on HEAVY work. What Keel lacked was early detection of **mis-routed**
work: a session that called a task FAST, or never routed it, editing
`lib/money/**` was caught only at the PR, by `keel-rigor`.

| # | Decision | Implication |
|---|---|---|
| D29 | **The `route` gate.** With `gates.route.mode: "block"`, Edit/Write/MultiEdit/NotebookEdit and shell writes (the governance gate's target parser; a directory holding surface paths counts) to a path under `policy.surfaces` are blocked until some feature ledger under `gates.ledger.dir` says `**Rigor:** HEAVY` with `G3` checked and `Ship` not. The `secrets` surface is left to the secrets gate. The agent can't open the gate itself: the ledger gate already blocks it from checking a gate box, so only the approver's `keel approve` does. **Off unless set**; `keel init` writes `"gates": { "route": { "mode": "block" } }` into new policies; the setting enters the lock only when present (`plugin/lib/gates/optional.mjs` now holds both D27's and D29's optional gates). `keel doctor` plants an edit and a redirect under the first surface directory, with a source edit as the allowed twin, and skips the case while a HEAVY plan is open (the gate rightly lets it through then) | Existing projects see no change until the approver adds the setting. With it on, surface code waits for an approved plan, which keel-v2 §2 already requires; FAST work never touches surface paths, so it pays nothing. Any open approved HEAVY plan opens every surface path, not only that feature's: ledgers don't record which paths a feature owns. A dropped feature must be parked (`**Blocked on:** paused`) or shipped, or its ledger keeps surface paths open; a parked ledger closes them. If the ledger gate is turned off, the agent could write its own approved ledger, so the two are meant to run together. Not seen, as with the governance and ledger gates: an interpreter writing a ledger or a surface file (`node -e`, `python -c`), and MCP file-writing tools. The secrets exclusion is by the surface key `secrets`. |

