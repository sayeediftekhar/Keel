# Architecture: <Project>

<!--
  The project's application of the seven-rung Systems Thinking framework (the Keel
  plugin's docs/SYSTEMS_THINKING_FRAMEWORK.md; keel-dev G1/G2 walk it for HEAVY features)
  and, under "System shape", of its System Design framework (docs/SYSTEM_DESIGN_FRAMEWORK.md).
  Tier 3: reached through CLAUDE.md's authorities index, fetched on demand.
  Keel reads the module map: `keel compile` turns its Path and Stable/volatile columns
  into module-boundary rules (a stable module may not import a volatile one), checked
  by CI on the files a PR changes. Use one path or glob per row (e.g. src/billing/**).
-->

## Load-bearing pieces (built first, thin but correct)
Build these before any user-facing feature. Thinnest correct version only.
- [ ] Identity and tenancy model: <who is the user, what can they see>
- [ ] Core data model: <the core things and how they relate>
- [ ] Money model (if applicable): <how money is represented, stored, calculated>
- [ ] Core transaction: <the one thing the system exists to do>

## Module map (one job per module)
| Module | Path | Single job (one sentence, no "and also") | Stable or volatile |
|---|---|---|---|
| <module> | <src/module/**> | <one-sentence job> | <stable or volatile> |

## Iron Laws
The commit-blocking invariants live in LAWS.md; see them there, don't duplicate.
What they protect: <one line>

## Change surface decisions
- **Volatile (changes often):** <pieces>
- **Stable (foundation):** <pieces>
- **Separation mechanism:** <how volatile and stable are kept apart>

## System shape (numbers first)
<!-- Filled at G1 from the Keel plugin's docs/SYSTEM_DESIGN_FRAMEWORK.md (parts 1-3 and 9). Start on
     the default rung; a step up needs a figure. Mark estimates "est."; write "platform: <name>"
     for what the host decides. -->
| Load figure | Now | At 10× | Source (measured, or est. and why) |
|---|---|---|---|
| <busiest request path, per second, average / peak> | <n> | <n> | <where the number comes from> |
| <read/write mix> | <n> | <n> | <source> |
| <data size, and growth per month> | <n> | <n> | <source> |
| <largest fan-out: rows or recipients per action, worst user> | <n> | <n> | <source> |

- **Targets:** response time p95 <ms> / p99 <ms> at the client; downtime tolerated <minutes per
  month>; data that may be lost in a failure <none / seconds / minutes>
- **App tier:** <A0 one instance | A1 several instances | A2 plus a worker | A3 separate service>.
  Trigger and figure: <or "default">
- **Data tier:** <D0 one database | D1 bigger node | D2 standby | D3 read replica | D4 derived copy |
  D5 partitioned | D6 several writers>. Trigger and figure: <or "default">
- **System of record:** <the one store that is the authority for each kind of data>
- **Derived copies:** <each cache, index, replica or counter: source, update path, staleness
  allowed, how to rebuild. Or "none">
- **Revisit when:** <the figure and value that reopens this section>

## Sequencing plan
- **Phase 0 (foundation):** <thin, correct load-bearing pieces>
- **Slice 1:** <first complete vertical feature, database → UI>
- **Slice 2:** <next slice, ordered by dependency, not excitement>

<!-- Each slice: database → logic → interface → UI, verified in the real environment
     before the next begins. -->
