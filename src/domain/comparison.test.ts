import { makeRepoInfo, makeRepoResult } from "@shared/tests";
import { describe, expect, it } from "vitest";
import { toRepositoryFullName } from "./brands";
import { compareStars, createSnapshot, rankByStars, topRepositories } from "./comparison";
import type { Snapshot } from "./types";

describe("compareStars", () => {
	it("handles a first run with no Baseline Snapshot", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 10 }), makeRepoInfo({ name: "repo-b", stars: 20 })];
		const result = compareStars({ currentRepos: repos, baselineSnapshot: null });

		expect(result.summary.totalStars).toBe(30);
		expect(result.summary.totalDelta).toBe(30);
		expect(result.summary.changed).toBe(true);
		expect(result.repos).toHaveLength(2);
		expect(result.repos[0].isNew).toBe(true);
		expect(result.repos[0].delta).toBe(0);
	});

	it("resolves a duplicated repository in the Baseline Snapshot to its last entry", () => {
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 10,
			repos: [
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 },
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 40 },
			],
		};

		const result = compareStars({
			currentRepos: [makeRepoInfo({ name: "repo-a", stars: 50 })],
			baselineSnapshot,
		});

		expect(result.repos).toHaveLength(1);
		expect(result.repos[0].previous).toBe(40);
		expect(result.repos[0].delta).toBe(10);
	});

	it("computes deltas against the Baseline Snapshot", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 15 }), makeRepoInfo({ name: "repo-b", stars: 18 })];
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 30,
			repos: [
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 },
				{ fullName: toRepositoryFullName("user/repo-b"), name: "repo-b", owner: "user", stars: 20 },
			],
		};

		const result = compareStars({ currentRepos: repos, baselineSnapshot });

		expect(result.summary.totalStars).toBe(33);
		expect(result.summary.totalPrevious).toBe(30);
		expect(result.summary.totalDelta).toBe(3);
		expect(result.summary.newStars).toBe(5);
		expect(result.summary.lostStars).toBe(2);
		expect(result.summary.changed).toBe(true);

		const repoA = result.repos.find((repo) => repo.name === "repo-a");
		expect(repoA?.delta).toBe(5);

		const repoB = result.repos.find((repo) => repo.name === "repo-b");
		expect(repoB?.delta).toBe(-2);
	});

	it("detects removed repositories", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 10 })];
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 30,
			repos: [
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 },
				{ fullName: toRepositoryFullName("user/repo-b"), name: "repo-b", owner: "user", stars: 20 },
			],
		};

		const result = compareStars({ currentRepos: repos, baselineSnapshot });
		const removed = result.repos.find((repo) => repo.name === "repo-b");

		expect(removed?.isRemoved).toBe(true);
		expect(removed?.current).toBe(0);
		expect(removed?.previous).toBe(20);
		expect(removed?.delta).toBe(-20);
	});

	it("counts a Removed Repository's Stars as lost and leaves them out of the total", () => {
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 30,
			repos: [
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 },
				{ fullName: toRepositoryFullName("user/repo-b"), name: "repo-b", owner: "user", stars: 20 },
			],
		};

		const result = compareStars({
			currentRepos: [makeRepoInfo({ name: "repo-a", stars: 10 })],
			baselineSnapshot,
		});

		expect(result.summary.totalStars).toBe(10);
		expect(result.summary.totalPrevious).toBe(30);
		expect(result.summary.totalDelta).toBe(-20);
		expect(result.summary.lostStars).toBe(20);
		expect(result.summary.newStars).toBe(0);
	});

	it("reads a rename as a Removed Repository plus a New Repository, so lost Stars outrun the net delta", () => {
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 130,
			repos: [
				{ fullName: toRepositoryFullName("user/old-name"), name: "old-name", owner: "user", stars: 100 },
				{ fullName: toRepositoryFullName("user/keep"), name: "keep", owner: "user", stars: 30 },
			],
		};

		const result = compareStars({
			currentRepos: [makeRepoInfo({ name: "new-name", stars: 100 }), makeRepoInfo({ name: "keep", stars: 30 })],
			baselineSnapshot,
		});

		expect(result.repos.find((repo) => repo.name === "new-name")?.isNew).toBe(true);
		expect(result.repos.find((repo) => repo.name === "old-name")?.isRemoved).toBe(true);
		expect(result.summary.totalStars).toBe(130);
		expect(result.summary.totalDelta).toBe(0);
		expect(result.summary.lostStars).toBe(100);
		expect(result.summary.newStars).toBe(0);
		expect(result.summary.changed).toBe(true);
	});

	it("treats a Removed Repository with no Stars as a change that loses none", () => {
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 10,
			repos: [
				{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 },
				{ fullName: toRepositoryFullName("user/empty"), name: "empty", owner: "user", stars: 0 },
			],
		};

		const result = compareStars({
			currentRepos: [makeRepoInfo({ name: "repo-a", stars: 10 })],
			baselineSnapshot,
		});

		expect(result.repos.find((repo) => repo.name === "empty")?.isRemoved).toBe(true);
		expect(result.summary.lostStars).toBe(0);
		expect(result.summary.totalDelta).toBe(0);
		expect(result.summary.changed).toBe(true);
	});

	it("detects newly added repositories", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 10 }), makeRepoInfo({ name: "new-repo", stars: 5 })];
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 10,
			repos: [{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 }],
		};

		const result = compareStars({ currentRepos: repos, baselineSnapshot });
		const newRepo = result.repos.find((repo) => repo.name === "new-repo");

		expect(newRepo?.isNew).toBe(true);
		expect(newRepo?.delta).toBe(0);
		expect(result.summary.changed).toBe(true);
	});

	it("reports no changes when stars are identical", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 10 })];
		const baselineSnapshot: Snapshot = {
			timestamp: "2026-01-01T00:00:00Z",
			totalStars: 10,
			repos: [{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 10 }],
		};

		const result = compareStars({ currentRepos: repos, baselineSnapshot });
		expect(result.summary.changed).toBe(false);
		expect(result.summary.totalDelta).toBe(0);
	});
});

describe("createSnapshot", () => {
	it("creates a snapshot with timestamp and repo data", () => {
		const repos = [makeRepoInfo({ name: "repo-a", stars: 10 })];
		const summary = {
			totalStars: 10,
			totalPrevious: 0,
			totalDelta: 10,
			newStars: 0,
			lostStars: 0,
			changed: false,
		};

		const now = new Date("2026-03-04T12:00:00.000Z");

		const snapshot = createSnapshot({ currentRepos: repos, summary, now });

		expect(snapshot.timestamp).toBe(now.toISOString());
		expect(snapshot.totalStars).toBe(10);
		expect(snapshot.repos).toHaveLength(1);
		expect(snapshot.repos[0]).toEqual({
			fullName: "user/repo-a",
			name: "repo-a",
			owner: "user",
			stars: 10,
		});
	});
});

describe("rankByStars and topRepositories", () => {
	const repos = [
		makeRepoResult({ name: "small", overrides: { current: 5 } }),
		makeRepoResult({ name: "large", overrides: { current: 90 } }),
		makeRepoResult({ name: "gone", overrides: { current: 0, isRemoved: true } }),
		makeRepoResult({ name: "middling", overrides: { current: 40 } }),
	];

	it("ranks by Star Count, descending", () => {
		expect(rankByStars(repos).map((repo) => repo.name)).toEqual(["large", "middling", "small"]);
	});

	it("excludes Removed Repositories", () => {
		expect(topRepositories({ repos, limit: 10 })).not.toContain("user/gone");
	});

	it("cuts the ranking at the limit and returns full names", () => {
		expect(topRepositories({ repos, limit: 2 })).toEqual(["user/large", "user/middling"]);
	});

	it("leaves the caller array untouched", () => {
		const order = repos.map((repo) => repo.name);
		topRepositories({ repos, limit: 2 });

		expect(repos.map((repo) => repo.name)).toEqual(order);
	});

	it("returns an empty list when nothing survives", () => {
		expect(topRepositories({ repos: [], limit: 5 })).toEqual([]);
		expect(topRepositories({ repos, limit: 0 })).toEqual([]);
	});
});
