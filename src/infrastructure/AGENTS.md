# src/infrastructure

## github/

- A stargazer request sets `accept: application/vnd.github.star+json` on the request itself. Without it GitHub returns
  bare user objects with no `starred_at`, every page fails `GitHubStargazerRowSchema`, and the star-history
  reconstruction has nothing to work from.
- `MAX_REACHABLE_PAGE` is 400 because GitHub only pages through a repo's oldest 40,000 stargazers. A full fetch that
  reaches the ceiling cannot tell whether more exist, so it is marked `incomplete`: the reachable window never moves,
  and diffing it would report zero new Stargazers on every Run.
- `fetchAllStargazers` is sequential on purpose. In parallel it trips GitHub's secondary rate limit, which GitHub
  answers with either a `429` or a `403`, and `@octokit/plugin-retry`, with the defaults the tracker attaches, retries
  the `429` alone.
- `fetchRepos` requests `sort: 'full_name'`, and the repository order of every Report relies on it.
- The GitHub row types are inferred from the hand-written schemas in `github/types.ts`, not taken from octokit's
  generated types, which exist at compile time only. A new field goes into the schema and into `makeRepo` in
  `filters.test.ts`.

## git/ and persistence/

- The remote probe is `ls-remote --heads` without `--exit-code`, so an absent branch is empty output and a failing
  probe throws git's own text. Read as absence, a network, DNS or auth failure would build an orphan and push it over
  the real branch.
- The token reaches git as the bare `http.extraheader`, a fallback rather than an override. `actions/checkout`
  persists its credential under the URL-scoped `http.https://github.com/.extraheader`, and when both match git sends
  only the URL-scoped one, so with the default `persist-credentials: true` the Run authenticates with checkout's token,
  and `github-token` is what git uses only when checkout persisted nothing. A leading `-c http.extraheader=` cannot
  clear a URL-scoped entry, and hardcoding the URL-scoped key would break GitHub Enterprise. Trace what git sends
  (`GIT_TRACE_CURL`) before adding a reset: reasoning from the config file gets this wrong.
- `execute` puts the whole argv in its error message, so a secret passed in argv goes through `core.setSecret` before
  the command runs, as `authenticatedArgs` does for the token.
- An existing Data Branch is checked out from `origin/<branch>` with a detached HEAD, which is why `commitAndPush`
  pushes `HEAD:<dataBranch>`; change neither half alone.
- `publish` writes every file and then commits, and `add -A` inside `commitAndPush` is what stages them, so a new
  write goes before the commit; `data-branch.test.ts` pins the order.
- In `commitAndPush`, a successful `diff --cached --quiet` means nothing is staged, so the commit path is the `catch`
  branch.
- Bump `DATA_FORMAT_VERSION` in the same commit as any change to `History`, `Snapshot` or `SnapshotRepo`
  ([ADR 0015](../../docs/adr/0015-the-stored-history-declares-its-format-version.md)); nothing checks that.
- The Data Branch JSON is written with a 2-space indent and no trailing newline; changing either rewrites the whole
  file in every user's data branch.
- `stars-badge.svg`, `stars-data.json`, `stars-data.csv`, `stargazers.json` and the report `README.md` are named in
  users' workflows and READMEs, so renaming one breaks consumers outside this repository.
- `.<dataBranch>` is a hidden directory inside the user's checkout for the duration of the Run, so their linters,
  upload-artifact globs and other actions see it until `cleanup`.
- `storage.test.ts` and `worktree.test.ts` mock `@actions/core` with `info`, `debug` and `setSecret` alone, so a
  `core.warning` added to `storage.ts` or `worktree.ts` fails those suites with "not a function".
