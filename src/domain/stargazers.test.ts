import { makeStargazer, makeStargazerMap } from "@shared/tests";
import { describe, expect, it } from "vitest";
import { toRepositoryFullName } from "./brands";
import type { RepoStargazers, Stargazer } from "./stargazers";
import { buildStargazerMap, diffStargazers } from "./stargazers";

interface MakeStarParams {
	login: string;
	starredAt?: string;
}

const makeStar = ({ login, starredAt = "2026-01-15" }: MakeStarParams): Stargazer =>
	makeStargazer({ login, starredAt });

describe("diffStargazers", () => {
	it("treats all as new when previous map is empty (first run)", () => {
		const current: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [makeStar({ login: "alice" }), makeStar({ login: "bob" })],
			},
		];
		const result = diffStargazers({ current, previousMap: {} });

		expect(result.totalNew).toBe(2);
		expect(result.entries).toHaveLength(1);
		expect(result.entries[0].newStargazers.map((stargazer) => stargazer.login)).toEqual(["alice", "bob"]);
	});

	it("returns empty when no changes", () => {
		const current: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [makeStar({ login: "alice" }), makeStar({ login: "bob" })],
			},
		];
		const previousMap = makeStargazerMap({ "user/repo-a": ["alice", "bob"] });
		const result = diffStargazers({ current, previousMap });

		expect(result.totalNew).toBe(0);
		expect(result.entries).toHaveLength(0);
	});

	it("detects partial overlap correctly", () => {
		const current: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [
					makeStar({ login: "alice", starredAt: "2026-01-10" }),
					makeStar({ login: "bob", starredAt: "2026-01-20" }),
					makeStar({ login: "charlie", starredAt: "2026-01-15" }),
				],
			},
		];
		const previousMap = makeStargazerMap({ "user/repo-a": ["alice"] });
		const result = diffStargazers({ current, previousMap });

		expect(result.totalNew).toBe(2);
		expect(result.entries[0].newStargazers.map((stargazer) => stargazer.login)).toEqual(["bob", "charlie"]);
	});

	it("sorts new stargazers by date descending", () => {
		const current: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [
					makeStar({ login: "alice", starredAt: "2026-01-01" }),
					makeStar({ login: "bob", starredAt: "2026-01-20" }),
					makeStar({ login: "charlie", starredAt: "2026-01-10" }),
				],
			},
		];
		const result = diffStargazers({ current, previousMap: {} });

		expect(result.entries[0].newStargazers.map((stargazer) => stargazer.login)).toEqual(["bob", "charlie", "alice"]);
	});

	it("handles newly added repo", () => {
		const current: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/new-repo"), stargazers: [makeStar({ login: "alice" })] },
		];
		const previousMap = makeStargazerMap({ "user/old-repo": ["bob"] });
		const result = diffStargazers({ current, previousMap });

		expect(result.totalNew).toBe(1);
		expect(result.entries[0].repoFullName).toBe("user/new-repo");
	});

	it("excludes sampled repos from the diff and reports them in sampledRepos", () => {
		const current: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [makeStar({ login: "alice" })] },
			{ repoFullName: toRepositoryFullName("user/huge"), stargazers: [makeStar({ login: "bob" })], sampled: true },
		];
		const result = diffStargazers({ current, previousMap: {} });

		expect(result.totalNew).toBe(1);
		expect(result.entries.map((entry) => entry.repoFullName)).toEqual(["user/repo-a"]);
		expect(result.sampledRepos).toEqual(["user/huge"]);
	});

	it("reports nobody as new for a repository whose fetch came back incomplete", () => {
		const current: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [makeStar({ login: "alice" })] },
			{
				repoFullName: toRepositoryFullName("user/big"),
				stargazers: [makeStar({ login: "oldest-1" })],
				incomplete: true,
			},
		];
		const result = diffStargazers({ current, previousMap: makeStargazerMap({ "user/big": ["newer-2"] }) });

		expect(result.totalNew).toBe(1);
		expect(result.entries.map((entry) => entry.repoFullName)).toEqual(["user/repo-a"]);
		expect(result.sampledRepos).toBeUndefined();
	});

	it("omits sampledRepos when no repo is sampled", () => {
		const current: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [makeStar({ login: "alice" })] },
		];
		const result = diffStargazers({ current, previousMap: {} });

		expect(result.sampledRepos).toBeUndefined();
	});

	it("handles multiple repos with mixed changes", () => {
		const current: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [makeStar({ login: "alice" }), makeStar({ login: "bob" })],
			},
			{ repoFullName: toRepositoryFullName("user/repo-b"), stargazers: [makeStar({ login: "charlie" })] },
		];
		const previousMap = makeStargazerMap({
			"user/repo-a": ["alice", "bob"],
			"user/repo-b": [],
		});
		const result = diffStargazers({ current, previousMap });

		expect(result.totalNew).toBe(1);
		expect(result.entries).toHaveLength(1);
		expect(result.entries[0].repoFullName).toBe("user/repo-b");
	});
});

describe("buildStargazerMap", () => {
	it("builds map from repo stargazers", () => {
		const repoStargazers: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				stargazers: [makeStar({ login: "alice" }), makeStar({ login: "bob" })],
			},
			{ repoFullName: toRepositoryFullName("user/repo-b"), stargazers: [makeStar({ login: "charlie" })] },
		];
		const map = buildStargazerMap({ repoStargazers, previousMap: {} });

		expect(map).toEqual({
			"user/repo-a": ["alice", "bob"],
			"user/repo-b": ["charlie"],
		});
	});

	it("returns empty map for empty input", () => {
		const map = buildStargazerMap({ repoStargazers: [], previousMap: {} });

		expect(map).toEqual({});
	});

	it("skips sampled repos so partial lists do not corrupt the next diff", () => {
		const repoStargazers: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [makeStar({ login: "alice" })] },
			{ repoFullName: toRepositoryFullName("user/huge"), stargazers: [makeStar({ login: "bob" })], sampled: true },
		];
		const map = buildStargazerMap({ repoStargazers, previousMap: {} });

		expect(map).toEqual({ "user/repo-a": ["alice"] });
	});

	it("carries previously known logins forward for a sampled repo", () => {
		const repoStargazers: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/huge"), stargazers: [makeStar({ login: "bob" })], sampled: true },
		];
		const map = buildStargazerMap({
			repoStargazers,
			previousMap: makeStargazerMap({ "user/huge": ["alice", "bob"] }),
		});

		expect(map).toEqual({ "user/huge": ["alice", "bob"] });
	});

	it("carries previously known logins forward when a fetch came back incomplete", () => {
		const repoStargazers: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [], incomplete: true },
		];
		const map = buildStargazerMap({
			repoStargazers,
			previousMap: makeStargazerMap({ "user/repo-a": ["alice", "bob"] }),
		});

		expect(map).toEqual({ "user/repo-a": ["alice", "bob"] });
	});

	it("does not resurrect a repo that has no previous entry", () => {
		const repoStargazers: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/repo-a"), stargazers: [], incomplete: true },
		];
		const map = buildStargazerMap({ repoStargazers, previousMap: {} });

		expect(map).toEqual({});
	});

	it("keeps a repository that left the Tracked Set, so its return is not a fabricated spike", () => {
		const repoStargazers: RepoStargazers[] = [
			{ repoFullName: toRepositoryFullName("user/still-tracked"), stargazers: [makeStar({ login: "octocat" })] },
		];
		const previousMap = makeStargazerMap({
			"user/still-tracked": ["octocat"],
			"user/dropped-below-min-stars": ["defunkt"],
		});

		const map = buildStargazerMap({ repoStargazers, previousMap });

		expect(map[toRepositoryFullName("user/dropped-below-min-stars")]).toEqual(["defunkt"]);
	});

	it("keeps the stored logins when a fetch was truncated, not the partial list", () => {
		const repoStargazers: RepoStargazers[] = [
			{
				repoFullName: toRepositoryFullName("user/big"),
				stargazers: [makeStar({ login: "oldest-1" }), makeStar({ login: "oldest-2" })],
				incomplete: true,
				coveredStars: 2,
			},
		];
		const previousMap = makeStargazerMap({ "user/big": ["oldest-1", "oldest-2", "newer-3", "newer-4"] });

		const map = buildStargazerMap({ repoStargazers, previousMap });

		expect(map[toRepositoryFullName("user/big")]).toEqual(["oldest-1", "oldest-2", "newer-3", "newer-4"]);
	});
});
