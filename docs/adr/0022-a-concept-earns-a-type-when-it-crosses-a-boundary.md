# 22. A concept earns a type when it crosses a boundary

Date: 2026-08-29

## Status

Accepted

## Context

DDD splits cleanly in two here, and only one half is negotiable. The **strategic** half, one ubiquitous
language and a domain that owes nothing to its host, is what the rest rests on, and is settled in
[ADR 0004](./0004-layered-source-structure.md). The **tactical** half, the catalogue of value objects,
aggregates, repositories and events, is where the method asks for an abstraction _before the code has earned
it_. Taken on faith it produces boilerplate that ends up hiding the rules it was supposed to protect: a
wrapper per primitive, a parse and an unwrap at every reader, and a rule that is now spread across a type, a
guard and a test instead of stated once where someone will read it.

So the tactical half needs a test of its own, and the question it has to answer keeps coming up during
review: this value is a bare `string` or a bare `number`, should it be a type?

Answering "yes" by reflex is expensive here in a way it is not in a larger codebase. Every layer boundary a
new type crosses is an import the layer table has to allow, a field on the persisted `stars-data.json` or
`stargazers.json` that `DATA_FORMAT_VERSION` then has to account for, and a fixture in
[`src/shared/tests`](../../src/shared/tests) that every test copies from. The action has one use case, so
there is no second consumer to amortise it against. The tree's own history shows what the reflex produces:
`getAdaptiveThreshold`, `getLastSnapshot`, `linearRegression` and `weightedMovingAverage` were all exported
purely so a test could reach them, and their only reader was that test.

Answering "no" by reflex is what left `fetchRepoStargazers` reporting a list truncated at GitHub's page
ceiling as a complete enumeration, and `readStargazers` handing back whatever `JSON.parse` produced under the
`StargazerMap` type until an entry holding a number failed a whole Run inside `diffStargazers`.

[ADR 0004](./0004-layered-source-structure.md) settles the shape at the level of layers, and drops the DDD
tactical patterns one by one with a reason for each. It leaves exactly one of them undecided, because it
cannot be decided once for the whole tree: value objects. This file is that decision, taken per concept.

What was missing was not an opinion. It was a written order of questions, so that two reviews of the same
finding reach the same answer, and so that a finding which was deliberately _not_ modelled leaves a trace
instead of being re-raised every six months.

## Decision

**The questions, asked in order. A concept earns a type only when the answers carry it there.**

1. **Is the illegal state reachable?** A shape the type permits but no code path produces is a guard, not a
   bug. Protect it the cheapest way that turns it into a compile error or a loud failure, and say in the
   commit message that it is a guard, so the next reader does not mistake the test for a reproduction.
2. **Does anyone read it?** Modelling a concept nothing consumes invents a type whose only reader is its own
   test. This tree already deleted four such exports, the ones named above, and `pnpm test:docs` now fails on
   a runtime export with no production reader.
3. **Does it cross a boundary?** A concept that leaves `@domain`, reaches an action output, is written to the
   Data Branch, or is spelled twice in two dialects has earned a real type. One that lives inside a single
   function has not.

**A "no" to every one of them means writing the rule rather than coding it**: a rule in
[`CODING_STANDARDS.md`](../../CODING_STANDARDS.md), a bullet in the folder's `AGENTS.md`, an assertion in
[`docs-consistency.test.ts`](../docs-consistency.test.ts), or an ADR. A divergence that is _named_ is
finished work rather than a debt, and the maintenance contract in [AGENTS.md](../../AGENTS.md) is what keeps
the name true.

The alternative this file exists to stop being re-proposed is turning every primitive into a branded type across
the tree. A brand is the plain string at run time (`string & { readonly [brand]: true }`), so it moves nothing on the
Data Branch and needs no `DATA_FORMAT_VERSION` bump; what it costs is an import in each layer it crosses and a
constructor at each boundary it enters through, and it earns that only where a guard can refuse something. The
primitives `fullName`, `starredAt` and `timestamp` were weighed one by one: `fullName` passes, and is branded as
`RepositoryFullName`; `starredAt` and `timestamp` have no invariant a guard could enforce and stay strings. The
worked cases below are that record.

### Worked cases

Every one is real, from this repository, and each names where it ended up.

**Fixed, because every answer was yes: a stargazer fetch stopped by the page ceiling.**
`fetchRepoStargazers` ends either on a page shorter than `STARGAZER_PAGE_SIZE` or on exhausting
`MAX_REACHABLE_PAGE`, and it reported both as a clean enumeration. Reachable on any repository above 40,000
Stars, which is the number `MAX_REACHABLE_STARGAZERS` is named after. Read by `diffStargazers` and
`buildStargazerMap`. Crosses into the Data Branch. The concept already had a name, `incomplete`; the fetch
was simply not setting it. The user-facing half is in
[Known Limitations](https://github.com/fbuireu/github-star-tracker/wiki/Known-Limitations).

**Fixed as a guard, because question 1 was no: a malformed `stargazers.json` entry.** Nothing this action
writes produces `{"user/repo": 5}`, so the way in is a hand-edited Data Branch, which
[ADR 0021](./0021-an-unreadable-stored-history-fails-the-run.md) expects a user to do. But the outcome was a
`TypeError` out of `new Set(5)` that failed the Run, which is neither of the two behaviours that ADR weighs.
`readStargazers` now applies the container rule ADR 0021 already states for `readHistory`. No new type: the
repair is a few lines in the reader.

**Fixed as a guard, because question 3 was no: the first-run flag.** `buildReportModel` recovered
`isFirstRun` by comparing the rendered baseline date against the locale bundle's `report.firstRun` label. It
does not cross a layer, is not persisted, and no Snapshot timestamp can collide with any of those labels.
So no `FirstRun` value object; `prepareReportData` returns the boolean beside the string it already derives
from the same input, and the illegal state stops being representable.

**Rejected: a `Timestamp` type for `starredAt` and `timestamp`.** `starredAt` is compared with `localeCompare` in
`diffStargazers`, parsed with `toEpochMs` in `buildStarHistory` and checked with `Date.parse` in
`warnWhenHistoryIsUnreconstructable`, so the same primitive is read three ways, and a Snapshot's `timestamp` may be
unreadable by design ([ADR 0017](./0017-velocity-and-forecast-read-unparseable-timestamps-differently.md)). Question 3
says yes, but the one invariant a brand could certify, an ISO instant, is the one this action must tolerate
breaking, so the guard that makes one at a boundary would accept every string and the brand would rename `string`
without refusing anything; and the escape tests feed `starredAt` hostile text on purpose. The rule is already named
where a reader meets it: the stargazer-diffing section of `src/domain/AGENTS.md` states that the sort is correct only while
every value is a same-format ISO string, and [`CODING_STANDARDS.md`](../../CODING_STANDARDS.md) has
`@infrastructure` pass it through as GitHub's raw ISO string, never normalized. A written rule beats a type
that crosses every layer.

**Accepted as a brand: `RepositoryFullName`.** `fullName` is a `Map` key in `compareStars`, split on `/` for a
removed repository's owner, split again for the comparison chart's short labels, interpolated into GitHub URLs by
both report dialects, and turned into a filename by `perRepoChartFile`. All of those jobs, and it is persisted in
every Snapshot. It passes every question, and it was first rejected because a type would appear in `Snapshot`,
`SnapshotRepo`, `RepoInfo`, `RepoResult` and `StargazerMap`, and so in the persisted format and its version. A brand
does not: it is the plain string, the file is byte for byte what it was, and `DATA_FORMAT_VERSION` stays. What it
buys is a guard that refuses a string that is not one owner and one name at the two places a name enters (a GitHub
row and a stored Snapshot, through `RepositoryFullNameSchema`), which is also what makes `perRepoChartFile`'s single
`replace` safe, and a name that cannot be confused with a `name`, an `owner` or a login. The hazards named where they
bite stay named: `compareStars` still resolves duplicate keys last-wins.

**Accepted as a brand: `DataBranchName`.** The `data-branch` input is the one value that reaches a git argument
(`ls-remote`, `checkout --orphan`, the `HEAD:<branch>` refspec) and a path (`.<branch>`), and `loadConfig` already
refuses a name git does not accept. The brand carries that check to the adapters, so `initializeDataBranch` and
`commitAndPush` cannot be handed a string that skipped it.

**Rejected: a URL, a login, a `name` or an `owner`, a Star Count or a Delta.** The Reports escape every one of them
and the escape tests feed them hostile text on purpose (`avatarUrl: "<b>"`), so a guard that refused such a value would
make the cases the escaping exists for unreachable; and a Star Count or a Delta is arithmetic, where every sum would
have to be branded again.

**Rejected: unifying the two chart style projections.** `charts.ts` and `emailChartStyle` both project
`Config` onto an adapter style, and a set of options appears in both. The parity a shared type would assert is
false, which [ADR 0014](./0014-charts-are-built-as-a-spec-and-rendered-by-adapters.md) and
[`src/presentation/AGENTS.md`](../../src/presentation/AGENTS.md) both already say: `chart.ts` collapses two
curves onto one, reads `emailTheme` rather than `chartTheme`, and never receives `maxPoints`. The drift is
guarded instead by a test that renders a run twice per shared option, which is the written rule doing the
work a type would do badly.

**Rejected: importing `MS_PER_DAY` into the fixtures.** [`src/shared/tests`](../../src/shared/tests)
redeclares the constant `@domain/constants` owns. The layer table allows `@shared` only a type-only import
from `@domain`, so the obvious fix is the thing the boundary forbids, and the duplicate is one line of
arithmetic that cannot drift silently, because every fixture asserting a date would move with it. Left as it
is, and named here so it is not re-raised as an oversight.

## Consequences

- A finding closed by a written rule is closed. Reopening one means showing that one of the
  answers changed, not that the primitive still looks untyped. The `starredAt` and `timestamp`, chart
  style and `MS_PER_DAY` cases above are closed on that basis.
- **The commit message has to say which answer applied.** "This is a guard" does real work: it tells the
  next reader that the accompanying test constructs an unreachable state deliberately, so they do not go
  looking for the user report behind it. A guard whose commit does not say so reads as a fixed bug and
  attracts a second, redundant fix later.
- This makes some real defects slower to reach. Question 1 asks for a reachability argument before any
  code moves, and a wrong "not reachable" leaves a live bug in place. The page-ceiling case is exactly that
  shape: it looked like a guard until the direction of GitHub's pagination made it reachable on every Run
  for the repositories the feature exists for. When the argument is not conclusive, treat it as reachable.
- It does not license leaving primitives untyped by default. Every question has to fail. A concept
  that reaches an action output or the Data Branch has already answered the boundary question.
- **Where it bites:** the _Types_ section of [`CODING_STANDARDS.md`](../../CODING_STANDARDS.md) points here, and
  each rejected case above is also named in the folder guide that owns it, so a reader meets the rule before
  they meet this file.
