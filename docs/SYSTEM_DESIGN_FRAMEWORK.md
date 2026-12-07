<!-- Keel's own on-demand reference (D25). keel-dev loads it at G1/G2 for HEAVY features, and before any
     change that adds a deployable, a datastore, a second copy of data, a queue, a scheduled job or a
     network hop. Never loaded at session start. A project's answers live in its docs/ARCHITECTURE.md
     under "System shape" and in each feature's spec.md. -->

# System Design for Agentic Builders

How to choose the shape of a running system and keep its data correct: how many deployables, how
many copies of the data, and what must still hold when two things happen at once or a call
half-fails. The seven rungs (`SYSTEMS_THINKING_FRAMEWORK.md`, beside this file) shape the *code*;
this shapes the *system the code runs in*.

**Sources.** Parts 1 to 9 are distilled from Martin Kleppmann, *Designing Data-Intensive
Applications* (O'Reilly, 2017), in Keel's own words and checked against the text; chapter numbers
are in square brackets. *Beyond the book* comes from general knowledge of other titles and was
**not** checked against them.

**The core idea.** Every extra moving part (a second server, a second copy of the data, a queue, a
service boundary) buys one specific thing and costs a class of bugs that one process with one
database cannot have. So write the numbers down, start from the simplest shape that meets them, and
move up one step only when a named trigger fires. Each step up brings questions the spec must answer.

## How to use it

- **G1 Align:** parts 1 to 3. Answers are rows in `docs/ARCHITECTURE.md` → *System shape*.
- **G2 Spec:** parts 4 to 7. Answers go under the existing §Architecture headings of `spec.md`
  (Keel's `conventions/tickets-and-context.md` §4).
- **Ship and Maintain:** part 8.
- Every part ends with **Done when**: the line that must exist before moving on.
- **Skip honestly.** When a part's condition (part 0) is false, write `n/a: <reason>` in one line.
- **Platform decides.** When the host makes a choice for you (instance count on a serverless
  platform, failover on a managed database), write `platform: <name>` and move on. Design only what
  you operate.
- **No figure, no step up.** A step above the default with no number behind it goes to
  `Open decisions` for the human. It is never a silent guess.

## Part 0: Does this apply?

| Part | Applies when the change… |
|---|---|
| 1 Numbers | adds a request path, table or job (asked once per project, then only for what changes) |
| 2 App tier | adds or splits a deployable, or must survive a deploy or restart without downtime |
| 3 Data tier | adds a datastore, a replica or a partition, or picks a data model |
| 4 Derived data | puts one fact in two places (cache, index, counter, replica, external system) |
| 5 Correctness | writes data that another request can also write |
| 6 Faults | makes a network call, uses a queue, runs on a schedule, or reads a clock |
| 7 Compatibility | changes a stored format, an API payload or a queued message |
| 8 Verify | reaches Ship with any answer from parts 4 or 5 |

## Part 1: Numbers first [ch. 1]

"Scales" and "reliable" mean nothing without figures. Record a handful, chosen for *this* system:

- **Throughput:** requests per second on the busiest path, average and peak.
- **Read/write mix:** which of the two dominates, and by how much.
- **Data:** rows and gigabytes today, and growth per month.
- **Fan-out:** the most rows or recipients one action touches, for the *worst* user, not the average.
- **Response time:** p50, p95 and p99 as the client sees them. Never a mean: the slowest requests
  often belong to the users with the most data, and a page that makes several backend calls is as
  slow as its slowest call.
- **Availability:** minutes of downtime tolerated per month, and how much recent data may be lost in
  a failure (none, seconds, minutes).

No measurement yet: write an estimate marked `est.` with its reasoning and where the real number
will come from.

**Rule of ten.** A shape that suits today's figures rarely suits ten times them, and a shape built
for a hundred times them is wasted effort that locks in wrong guesses. Design for the figures you
have plus about one order of magnitude. That order of magnitude is also the revisit trigger (part 9).

- **Danger signal:** a design argued with "it won't scale" or "we might need it", and no figure.
- **Done when:** *System shape* has a row per figure above: value now, value at ten times, source.

## Part 2: App tier, how many deployables? [ch. 1, 4, 8, 12]

Request handlers that keep no state are the cheap thing to run more of. Stay on a rung until its
trigger fires.

- **A0. One deployable, one instance** (or the platform runs it). The default.
- **A1. Several instances behind a load balancer.** *Move up when* the availability figure cannot
  absorb a restart or the loss of one machine, or peak load is measured past what a bigger instance
  fixes. *You now owe:* no state in the process, and two versions live during every deploy (part 7).
- **A2. A background worker beside it,** same code and database. *Move up when* work outlasts a
  request, must survive a restart, or must be retried. *You now owe:* the queue answers in part 6,
  and every job safe to run twice (part 5).
- **A3. A separately deployed service that owns its data.** *Move up when* a different team must
  release on its own schedule, across a module contract that is already clean (rungs 1 and 2).
  *You now owe:* everything in the next paragraph.

**State in the process** that breaks at A1: sessions, uploaded files on local disk, in-memory caches,
counters and rate limiters, in-process timers and cron (they now run once per instance: part 5,
"only one").

**What A3 costs.** A function call becomes a network call that can be slow, fail, or succeed without
telling you (part 6). No transaction spans the boundary, and two events in two services have no
agreed order (parts 4 and 5). Every payload carries a compatibility duty for as long as both sides
live (part 7). Neither side can join the other's data. A3 buys independent teams and releases. It
does not buy throughput (A1 does) or tidiness (modules do).

- **Danger signal:** services that must deploy together, share tables, or call each other in a chain
  to answer one request. That is every cost of A3 with none of the gain.
- **Done when:** *System shape* names the rung and, for each step above A0, the trigger and figure.

## Part 3: Data tier, how many copies? [ch. 1, 2, 3, 5, 6]

State is the expensive thing to distribute. Prefer the rung you are on.

- **D0. One relational database on one node,** with a backup you have restored. The default.
- **D1. A bigger node.** *Move up when* saturation is measured. *You now owe:* money.
- **D2. A standby that takes over on failure.** *Move up when* the availability figure needs it.
  *You now owe:* a stated loss window, because writes acknowledged just before a failover can vanish.
- **D3. Reads served from a replica.** *Move up when* read load exceeds one node, or readers are far
  from it. *You now owe:* the three stale-read answers below.
- **D4. A derived copy in another store** (cache, search index, analytics copy). *Move up when* a
  measured read is still too slow after indexing, or the query is a kind the database does badly.
  *You now owe:* all of part 4.
- **D5. Data partitioned across nodes.** *Move up when* data size or *write* volume exceeds the
  largest node. *You now owe:* a partition key, a plan for hot keys, and an answer for every query
  and transaction that crosses partitions.
- **D6. Writes accepted in more than one place** (several regions, or a client that works offline
  and syncs). *Move up when* writing while cut off from the leader is a hard requirement. *You now
  owe:* a written merge rule for conflicting writes, and life without write-time uniqueness.

**Data model (D0).** Relational is the default: it handles many-to-many relationships and joins. A
document or JSON column fits a self-contained tree that is always loaded whole. A graph model fits
data where anything can relate to anything and queries follow a variable number of hops. Data grows
more connected as features arrive, so choose for where the relationships are going.

**D3, three questions per read path moved to a replica.** May a user fail to see what they just
saved? May they see a newer state and then an older one? May they see an effect before its cause?
For each "no", name the remedy (read your own data from the leader, pin a user to one replica).
Then ask what happens when the lag is minutes, not milliseconds.

**D6 is a trap.** "Last write wins" silently discards data, and rules such as "unique" or "never
negative" cannot be enforced at write time. An offline-first mobile app is on this rung whether or
not anyone chose it.

Indexes follow the same logic at small scale: each speeds a read and taxes every write, so add one
for a measured query. Move analytics that scan history off the database serving users once they
slow it down (D4).

- **Danger signal:** a replica, cache or shard added "for scale" with no figure, or several writers
  with no written merge rule.
- **Done when:** *System shape* names the rung, the system of record for each kind of data, and the
  trigger and figure for each step above D0.

## Part 4: One system of record, everything else derived [ch. 9, 11, 12]

For every fact exactly one store is the authority. Every other place it appears (cache entry, search
document, counter column, replica, analytics copy, state held in a client) is **derived**: it can be
thrown away and rebuilt. For each derived copy the spec states four things: **source**, **update
path**, **staleness allowed**, and **how to rebuild it**.

- **One writer decides the order.** Request code never writes the same fact to two stores. Two
  requests can interleave so the stores end up disagreeing with no error raised, or one write can
  fail after the other succeeded. Write the source, then derive: in the same database transaction
  when both live there; otherwise from an ordered change log read by a consumer that is safe to
  repeat; or recompute on read and state how stale that is.
- **Database plus anything external** (a queue message, an email, a payment call, a file store) has
  no shared commit. Record the intent in the database in the same transaction as the state change
  (an outbox row), deliver from there with retries, and let the receiver drop duplicates (part 5).
- **Two channels race.** A worker told through a queue to fetch something from a store can arrive
  before the store shows it. Send the data it needs, or a version to wait for.
- **Rebuildable beats repairable.** Keep the ability to re-derive from the source. A bug in the
  derivation is then fixed by correcting the code and rebuilding, not by hand-editing data. Build
  the new copy beside the old one and switch, so the old one is still there to go back to.

- **Danger signals:** "we update both"; a cache with no stated staleness; a search index that can
  only be fixed by hand.
- **Done when:** §Architecture → *State & schema* lists each derived copy with its four fields.

## Part 5: Correct under concurrency and retries [ch. 7, 8, 9, 11, 12]

Two requests will overlap, and every request will eventually be sent twice. Tests rarely show
either. Answer these for each write path.

1. **Read, decide, write.** Code that reads a value, decides, then writes (deduct if the balance
   allows, book if the slot is free, insert if absent, load a list and save it back, add one in
   application code) can have its premise changed in between. Most databases' default isolation level
   does not prevent this. Name the protection, in this order of preference:
   - one atomic statement (`SET n = n + 1`, a conditional `UPDATE` whose row count you check, an
     insert that resolves its own conflict);
   - a database constraint (unique, check, foreign key, exclusion): rung 4, enforce by structure;
   - a lock on the rows the decision reads (`SELECT … FOR UPDATE`), which works only if they exist;
   - serializable isolation with a retry on serialization failure, needed when the decision rests
     on the *absence* of rows or on a *set* of rows.
2. **Rules across rows.** List every rule shaped like "at most one", "at least one", "no overlap",
   "total never exceeds", "unique". Each gets a constraint or serializable isolation. A check in
   code is not enforcement.
3. **Safe to repeat.** Every state-changing operation that can be retried (form post, webhook, queue
   consumer, scheduled job, client retry after a timeout) carries an operation ID made by the
   *originator* and stored under a unique constraint in the same transaction as its effect. A
   timeout means "unknown", not "failed": the first attempt may have worked.
4. **Transaction edges.** Writes that must succeed or fail together share one database transaction.
   No network call and no wait for a person inside it. A rollback does not unsend an email: external
   effects go through part 4's outbox. Retry only transient errors, with backoff and a limit.
5. **Strict, or apologise?** For each rule decide with the human: must a violation be impossible
   (then one database enforces it at write time), or may it happen briefly and be compensated
   (oversell, then refund)? The loose form is cheaper and stays available, and it is a business
   decision: park it in `Open decisions`. Never negotiable: integrity. No operation lost or applied
   twice, and the sums add up. Negotiable: how soon everyone sees it.
6. **Time.** Measure durations and timeouts with a monotonic clock. Never let wall-clock timestamps
   from different machines or user devices decide which write is newer or which event came first:
   clocks drift and jump. Use a sequence or version number from the database. Store when a thing
   happened separately from when it was processed.
7. **"Only one".** One scheduled run, one leader, one holder of a lock. A process can pause and wake
   up still believing it holds the lock. The thing being protected must refuse stale holders: a
   number that rises with each grant, checked on every write. A row lock or unique constraint in
   the one database is the simplest correct form. Do not invent a distributed lock.

- **Danger signals:** find-then-create; a balance or stock level read into a variable and written
  back; a handler with no operation ID; `updated_at` settling a conflict; cron on every instance.
- **Done when:** §Architecture → *Failure modes* has, per write path, the protection for
  read-decide-write, each cross-row rule with its enforcement, and the operation ID with the place
  its unique constraint lives. A rule that must block commits also goes to the project's `LAWS.md`
  with its two layers.

## Part 6: Faults, queues and jobs [ch. 1, 8, 10, 11]

Anything across a network can be slow, fail, or succeed without telling you.

- **Every outbound call** has a timeout taken from measured response times, a stated behaviour for
  the user when it fires, and a bounded retry with backoff, used only when the call is safe to
  repeat (part 5). Unlimited retries turn a slow dependency into an outage.
- **Slow is worse than down.** Say where work piles up when a dependency slows. Bound every queue
  and pool and choose what happens when it is full: reject, drop, or push back on the sender. An
  unbounded buffer only moves the failure.
- **Which queue.** Independent tasks, parallel workers, order irrelevant: a job queue (redelivery
  can reorder). Order per key matters, several consumers need the same events, or you need replay:
  a log partitioned by that key (one slow message holds up its partition).
- **Consumers** receive each message at least once, so they are safe to repeat (part 5). Name where
  a message goes after repeated failure, and alert on the backlog.
- **Scheduled jobs and backfills** read an input and produce an output with no other side effects.
  Running twice equals running once. A failed run leaves nothing half-applied. They take what they
  depend on (the time, a seed) as input, so a rerun reproduces. They do not write to the live
  database row by row at batch speed. Only one runs at a time (part 5, "only one").
- **Single points.** List what stops everything when it stops. Mark each accepted, with the downtime
  expected, or mitigated. Accepting is fine once it is written down.

Rollback, gradual rollout and a safe non-production environment already live in keel-dev's Ship
checklist and the invariant "Live is gated, test is free".

- **Danger signals:** a client call with no timeout; a retry loop with no limit; a queue with no
  backlog alert; a job that cannot be rerun.
- **Done when:** §Architecture → *Failure modes* has a row per dependency: timeout, retry, what the
  user sees, where work queues and its bound.

## Part 7: Compatible across a deploy [ch. 4]

During every deploy old and new code run side by side. Stored data outlives the code that wrote it.
Clients you do not control (mobile apps, API consumers, messages already queued) may never upgrade.
For each changed format (column, JSON field, request or response, message, cached value, file):

- **Both directions.** New code reads old data, and old code reads new data. The second is the one
  that gets forgotten.
- **Add, never repurpose.** New fields are optional or have a default. An existing field keeps its
  type and meaning. A removed name is never reused. Removal runs stop reading, stop writing, drop
  (Ship checklist line 4 covers the database half).
- **Unknown fields survive.** Old code that loads a record, edits it and saves it back must not
  erase fields it has never heard of.
- **Order of release.** For an API, servers before clients. For a queue, consumers understand the
  new message before any producer sends it, and messages in flight are still in the old format.
- **Cached values** written by the previous version: version the key or accept both shapes.
- **Clients you cannot upgrade** get a versioned API and a stated lifetime for each old version.
- **Big numbers in JSON** (IDs, money in minor units) travel as strings.
- **No language-native serialisation** for anything stored or sent to another process.

- **Danger signal:** a rename or a type change shipped in one step.
- **Done when:** §Architecture → *State & schema* says, per changed format, that old and new
  readers and writers were checked both ways, and gives the release order.

## Part 8: Verify, don't trust [ch. 1, 5, 12]

Guarantees fail quietly: a backup that will not restore, a derived copy that drifted, a rule the
code bypassed.

- A backup has been **restored**, and is restored again on a schedule.
- Each derived copy (part 4) has a **reconciliation** check against its source (a count, a checksum
  or a sample) that runs on a schedule and alerts on drift.
- Each loosely enforced rule (part 5, "strict or apologise") has a **query that finds violations**,
  run on a schedule.
- Each load figure from part 1 is **measured in production** (percentiles, queue backlog,
  replication lag at D3). The revisit trigger cannot fire otherwise.
- **Personal data:** every copy made in part 4 is another place to delete from. Keep what the
  feature needs, and say how a deletion reaches each copy (LAWS surface 3).

- **Done when:** Ship checklist line 5 names the metric for each load figure, and each check above
  is a *Maintain* job or marked not needed.

## Part 9: Record the decision

Each step up a ladder, and each "strict or apologise" call, is one line in `spec.md` → *Decisions*,
and a row in *System shape* when it changes the shape:

    <decision>. Because <figure or trigger>. Costs accepted: <from the ladder>.
    Revisit when <figure reaches a value, or a condition>.

A decision with no revisit line is treated as permanent by every later session. Some choices are
hard to undo: splitting data between services, a partition key, a public API's shape, accepting
writes in two places. Slow down for those, and prefer the reversible option while the figures are
still estimates.

## Beyond the book (not checked against the sources)

From general knowledge of the titles named. Use them as prompts, and verify before leaning on one.

- **When to split a service** (Newman, *Building Microservices*; Ford and others, *Software
  Architecture: The Hard Parts*): begin as one deployable with firm module boundaries and split
  along a boundary that has stopped moving. A service owns its data. Further triggers than A3
  lists: a part with a sharply different load, availability or security profile, or one that needs
  a different runtime. Extract gradually: new path beside the old, shift traffic, remove the old. A
  workflow across services is a chain of local transactions, each safe to repeat and each with a
  compensating action.
- **Stability patterns** (Nygard, *Release It!*): a circuit breaker stops calling a failing
  dependency for a while and fails fast; separate pools per dependency stop one slow call from
  taking every worker; shed load before the system collapses under it.
- **Availability targets** (Beyer and others, *Site Reliability Engineering*): state the target as
  an objective with a budget for failure; each extra nine costs far more than the last; a request
  is at best as available as its hard dependencies multiplied together, so have fewer of them or
  degrade without them.
- **Trade-offs** (Richards and Ford, *Fundamentals of Software Architecture*): name the few
  qualities that matter most for this system; every choice gives one up to gain another.
- **Rules as checks** (Ford, Parsons and Kua, *Building Evolutionary Architectures*): an
  architectural rule that matters becomes an automated check. In Keel: the module-boundary rule
  from the module map, and the two layers of every law.
- **Estimating** (Xu, *System Design Interview*): requests per day divided by 86,400 gives the
  average per second (a million a day is about twelve), and peak is a multiple of that; storage is
  items times size times retention.

## The one-paragraph version

Write the numbers first. Run one deployable and one database until a figure, not a fear, forces a
step up, and write down which figure. Keep one system of record per fact and derive every other
copy by one path. Protect every read-decide-write, give every retryable operation an ID, and put
rules that span rows in the database. Bound every wait and every queue. Change formats by adding,
in an order old code survives. Then check that the backup restores and the copies agree, and say
when the decision should be reopened.

## How the parts map to Keel

| Part | Where the answer lives | Checked at |
|---|---|---|
| 1 Numbers | `docs/ARCHITECTURE.md` → *System shape* | G1 |
| 2 App tier, 3 Data tier | *System shape*; `spec.md` → *Decisions* | G1 |
| 4 Derived data | `spec.md` → *State & schema* | G2, review |
| 5 Correctness | `spec.md` → *Failure modes*; `LAWS.md`; `CODING_STANDARDS.md` | G2, review |
| 6 Faults | `spec.md` → *Failure modes* | G2, review |
| 7 Compatibility | `spec.md` → *State & schema*; Ship line 4 | G2, Ship |
| 8 Verify | Ship line 5; *Maintain* jobs | Ship, retro |
| 9 Record | `spec.md` → *Decisions*; *System shape* | G1, G2 |
