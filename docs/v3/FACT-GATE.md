# Design note: a fact gate on danger paths (2026-12-08)

Status: **proposal, nothing built.** Asked for after a review of ECC (`affaan-m/ecc`): should Keel
refuse the first edit to a danger-surface file until the agent has established facts about it
(importers, public API, data shape)? The approver decides after reading this; it ends with a
recommendation.

## 1. What ECC built

ECC's GateGuard (`scripts/hooks/gateguard-fact-force.js`, about 2,800 lines plus libraries) is a
PreToolUse hook. It denies the first Edit or Write of each file in a session and asks questions
chosen by what the edit touches: who imports this, what calls it in this file, what shape the
data has, is there an existing helper, which test pins the behaviour. It does **not** trust the
agent's answer. A denial is lifted by evidence in the session transcript: a completed
`Grep`/`Glob` or shell search in the same turn whose scope covers the file ("prior-search
credit"). A `Read` does not count. Trivial edits (comments) and same-turn sibling files pass.

## 2. What ECC measured

ECC ran a pre-registered pilot (`docs/gateguard/question-effectiveness.md`): 6 trap scenarios,
4 arms (off, gate, gate minus the target question, placebo questions), 3 repetitions, 72 sessions.

| Arm | Passed | Median denials | Median turns |
|---|---:|---:|---:|
| off | 18/18 | 0 | 4.5 |
| gate | 18/18 | 1 | 6 |
| placebo | 18/18 | 1 | 6 |

**No outcome changed.** The gate cost about 45% more turns and 28% more tokens. ECC's own
reading: every trap hid its deciding fact in the repository, where agents already find it, so the
pilot measured nothing rather than proving the gate useless. Their next evaluation puts the
deciding fact "only in the user's head". That is the one case a fact gate can help: it makes the
agent stop and ask.

## 3. What Keel already does at that point

A danger-surface edit is HEAVY work by definition: the eleven-surface scan routes it, and
`keel-rigor` fails a PR whose diff touches a surface path under a FAST/LIGHT record. HEAVY work
already has, before any code:

- **G1 Align and G2 Spec**, approved by the human: the spec's *Architecture*, *State & schema* and
  *Failure modes* sections are exactly "importers, API, data shape", written down and reviewed.
- **verify-fact**: pin every real-world assumption before planning.
- **The ledger gate**: no product code while a HEAVY feature waits at a gate.

So on danger paths the question "did the agent establish the facts?" is already asked once per
feature, by a human, against a written spec. A per-file gate would ask it again, per file, of the
agent, at ECC's measured cost, in exactly the work where the human is already involved.

## 4. The gap that is left

What none of the above catches early is **mis-routing**: a session that called the work FAST, or
never routed at all, and starts editing `lib/money/**`. Today that is caught at the PR, by
`keel-rigor`, after the work is done. A much smaller hook than GateGuard closes that:

> **Surface tripwire.** On Edit/Write/shell-write of a path in `policy.surfaces`, if no feature
> ledger under `.scratch/` records `**Rigor:** HEAVY` for the current branch, deny once with:
> "`lib/money/ledger.ts` is surface 1 (value). Route the task first: this work is HEAVY."

It needs no transcript parsing and no questions. It reuses the surface globs `keel-rigor` already
reads and the ledger the ledger gate already reads, so it would be about 50 lines plus planted
cases for `keel doctor`. Its cost lands only on mis-routed work. It is a different feature from a
fact gate, and would get its own decision.

## 5. If a fact gate is built anyway

- Scope it to surface paths only, and to sessions whose ledger says HEAVY and G2 is approved
  (before G2, the spec is where facts belong).
- Credit evidence, never statements: a completed search covering the file in this turn, or a
  graphify `query`/`explain` on it (Keel's comprehension default).
- Trial first, pre-registered, with the deciding fact outside the repository (ECC's lesson),
  on one real project, against the `off` arm. Fund a build only if it changes outcomes by an
  agreed margin; report the turn and token cost either way.

## 6. Recommendation

**Do not build a GateGuard-style fact gate now.** ECC's own measurement found no outcome
benefit, at a real cost. On Keel's danger paths the facts are already demanded by G1/G2 and
verify-fact, and approved by a human.

**Consider the surface tripwire instead (§4).** It is cheap and deterministic, and it moves
mis-routing detection from PR time to the first edit. If approved, it goes through the normal
route as a HEAVY change (a new gate on agent writes).
