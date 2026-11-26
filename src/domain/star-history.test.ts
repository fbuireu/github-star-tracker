import { makeStargazer } from "@shared/tests";
import { describe, expect, it } from "vitest";
import { toRepositoryFullName } from "./brands";
import { buildStarHistory } from "./star-history";
import type { RepoStargazers } from "./stargazers";
import type { SnapshotRepo } from "./types";

const NOW = new Date("2026-06-25T00:00:00Z");
const MAX_REACHABLE_STARS = 40_000;

interface RepoTotalParams {
	fullName: string;
	stars: number;
}

function repoTotal({ fullName, stars }: RepoTotalParams): SnapshotRepo {
	const [owner, name] = fullName.split("/");

	return { fullName: toRepositoryFullName(fullName), name, owner, stars };
}

interface RepoStargazersParams {
	fullName: string;
	dates: string[];
	sampled?: boolean;
}

function repoStargazers({ fullName, dates, sampled = false }: RepoStargazersParams): RepoStargazers {
	return {
		repoFullName: toRepositoryFullName(fullName),
		stargazers: dates.map((starredAt) => makeStargazer({ starredAt })),
		sampled,
	};
}

describe("buildStarHistory", () => {
	it("returns an empty history when there are no valid starred_at dates", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: [] })],
			repos: [repoTotal({ fullName: "user/a", stars: 0 })],
			maxPoints: 30,
			now: NOW,
		});

		expect(result.snapshots).toEqual([]);
	});

	it("builds a cumulative, monotonic curve ending at the true total", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({
					fullName: "user/a",
					dates: ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z", "2026-03-01T00:00:00Z"],
				}),
				repoStargazers({ fullName: "user/b", dates: ["2026-01-15T00:00:00Z", "2026-04-01T00:00:00Z"] }),
			],
			repos: [repoTotal({ fullName: "user/a", stars: 3 }), repoTotal({ fullName: "user/b", stars: 2 })],
			maxPoints: 30,
			now: NOW,
		});

		expect(result.snapshots).toHaveLength(30);

		const totals = result.snapshots.map((snapshot) => snapshot.totalStars);
		for (let index = 1; index < totals.length; index++) {
			expect(totals[index]).toBeGreaterThanOrEqual(totals[index - 1]);
		}

		const last = result.snapshots.at(-1);
		expect(last?.totalStars).toBe(5);
		expect(last?.repos.find((repo) => repo.fullName === "user/a")?.stars).toBe(3);
		expect(last?.repos.find((repo) => repo.fullName === "user/b")?.stars).toBe(2);
	});

	it("uses exact cumulative counts when nothing is sampled", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({
					fullName: "user/a",
					dates: ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z", "2026-03-01T00:00:00Z"],
				}),
			],
			repos: [repoTotal({ fullName: "user/a", stars: 3 })],
			maxPoints: 2,
			now: NOW,
		});

		expect(result.snapshots).toHaveLength(2);
		expect(result.snapshots[0].repos[0].stars).toBe(1);
		expect(result.snapshots[1].repos[0].stars).toBe(3);
	});

	it("scales a sampled repo up so the terminal equals the true total", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({
					fullName: "user/huge",
					dates: ["2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z", "2026-05-01T00:00:00Z"],
					sampled: true,
				}),
			],
			repos: [repoTotal({ fullName: "user/huge", stars: 9000 })],
			maxPoints: 10,
			now: NOW,
		});

		const stars = result.snapshots.map((snapshot) => snapshot.repos[0].stars);
		expect(stars.at(-1)).toBe(9000);
		for (let index = 1; index < stars.length; index++) {
			expect(stars[index]).toBeGreaterThanOrEqual(stars[index - 1]);
			expect(stars[index]).toBeLessThanOrEqual(9000);
		}
	});

	it("ramps a >40k repo up to the true total instead of flattening the tail", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({
					fullName: "user/massive",
					dates: ["2024-01-01T00:00:00Z", "2024-06-01T00:00:00Z", "2025-01-01T00:00:00Z", "2025-09-01T00:00:00Z"],
					sampled: true,
				}),
			],
			repos: [repoTotal({ fullName: "user/massive", stars: 50000 })],
			maxPoints: 20,
			now: NOW,
		});

		const stars = result.snapshots.map((snapshot) => snapshot.repos[0].stars);

		const risesTowardTheTotalInsteadOfSittingFlatAtIt = (stars.at(-2) ?? 0) < 50000;
		const climbsThroughTheRampAboveTheCap = stars.some(
			(starCount) => starCount > MAX_REACHABLE_STARS && starCount < 50000,
		);
		const stillPeaksWithinTheReachablePortion = stars.some(
			(starCount) => starCount > 0 && starCount <= MAX_REACHABLE_STARS,
		);

		expect(stars.at(-1)).toBe(50000);
		for (let index = 1; index < stars.length; index++) {
			expect(stars[index]).toBeGreaterThanOrEqual(stars[index - 1]);
		}
		expect(risesTowardTheTotalInsteadOfSittingFlatAtIt).toBe(true);
		expect(climbsThroughTheRampAboveTheCap).toBe(true);
		expect(stillPeaksWithinTheReachablePortion).toBe(true);
	});

	it("holds a repo with stars but no fetched dates flat at its true total", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({ fullName: "user/a", dates: ["2026-01-01T00:00:00Z"] }),
				repoStargazers({ fullName: "user/b", dates: [] }),
			],
			repos: [repoTotal({ fullName: "user/a", stars: 1 }), repoTotal({ fullName: "user/b", stars: 500 })],
			maxPoints: 5,
			now: NOW,
		});

		const repoB = result.snapshots.map((snapshot) => snapshot.repos.find((repo) => repo.fullName === "user/b")?.stars);
		expect(repoB.every((starCount) => starCount === 500)).toBe(true);
	});

	it("does not fabricate a straight 0→total ramp for a >40k repo with no fetched dates (#148)", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({ fullName: "user/reachable", dates: ["2023-10-01T00:00:00Z", "2026-06-01T00:00:00Z"] }),
				repoStargazers({ fullName: "user/restricted", dates: [] }),
			],
			repos: [
				repoTotal({ fullName: "user/reachable", stars: 2 }),
				repoTotal({ fullName: "user/restricted", stars: 54_000 }),
			],
			maxPoints: 30,
			now: NOW,
		});

		const restricted = result.snapshots.map(
			(snapshot) => snapshot.repos.find((repo) => repo.fullName === "user/restricted")?.stars,
		);
		expect(restricted.every((starCount) => starCount === 54_000)).toBe(true);
	});

	it("anchors a partially covered repo at its real coverage instead of the 40k cap", () => {
		const entry = repoStargazers({
			fullName: "user/deep",
			dates: ["2024-02-01T00:00:00Z", "2024-08-01T00:00:00Z", "2025-02-01T00:00:00Z", "2025-06-01T00:00:00Z"],
		});

		const result = buildStarHistory({
			repoStargazers: [{ ...entry, coveredStars: 20_000 }],
			repos: [repoTotal({ fullName: "user/deep", stars: 54_000 })],
			maxPoints: 10,
			now: NOW,
		});

		const stars = result.snapshots.map((snapshot) => snapshot.repos[0].stars);
		expect(stars.at(-1)).toBe(54_000);
		for (let index = 1; index < stars.length; index++) {
			expect(stars[index]).toBeGreaterThanOrEqual(stars[index - 1]);
		}
		expect(stars).toContain(20_000);
		expect(stars.filter((count) => count < 20_000).every((count) => count % 5_000 === 0)).toBe(true);
		expect(stars).not.toContain(40_000);
	});

	it("keeps a zero-star repo at 0 in every snapshot", () => {
		const result = buildStarHistory({
			repoStargazers: [
				repoStargazers({ fullName: "user/a", dates: ["2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z"] }),
				repoStargazers({ fullName: "user/empty", dates: [] }),
			],
			repos: [repoTotal({ fullName: "user/a", stars: 2 }), repoTotal({ fullName: "user/empty", stars: 0 })],
			maxPoints: 8,
			now: NOW,
		});

		for (const snapshot of result.snapshots) {
			expect(snapshot.repos.find((repo) => repo.fullName === "user/empty")?.stars).toBe(0);
			expect(snapshot.repos).toHaveLength(2);
		}
	});

	it("raises a one-point budget to two snapshots, so a single star still draws a line", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: ["2026-06-01T00:00:00Z"] })],
			repos: [repoTotal({ fullName: "user/a", stars: 1 })],
			maxPoints: 1,
			now: NOW,
		});

		expect(result.snapshots).toHaveLength(2);
		expect(result.snapshots.at(-1)?.totalStars).toBe(1);
	});

	it("ignores invalid starred_at values", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: ["not-a-date", "2026-01-01T00:00:00Z", ""] })],
			repos: [repoTotal({ fullName: "user/a", stars: 2 })],
			maxPoints: 4,
			now: NOW,
		});

		expect(result.snapshots.at(-1)?.totalStars).toBe(2);
	});

	it("respects maxPoints and never drops the earliest history for a long span", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: ["2021-01-01T00:00:00Z", "2026-06-01T00:00:00Z"] })],
			repos: [repoTotal({ fullName: "user/a", stars: 2 })],
			maxPoints: 30,
			now: NOW,
		});

		expect(result.snapshots.length).toBeLessThanOrEqual(30);
		expect(result.snapshots[0].timestamp.startsWith("2021")).toBe(true);
	});

	it("reconstructs a weekly-cadence full history when maxPoints is 0", () => {
		const earliest = "2026-01-01T00:00:00Z";
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: [earliest, "2026-06-01T00:00:00Z"] })],
			repos: [repoTotal({ fullName: "user/a", stars: 2 })],
			maxPoints: 0,
			now: NOW,
		});

		const weekMs = 7 * 24 * 60 * 60 * 1000;
		const expectedBuckets = Math.ceil((NOW.getTime() - Date.parse(earliest)) / weekMs) + 1;
		expect(result.snapshots).toHaveLength(expectedBuckets);

		const firstGap = Date.parse(result.snapshots[1].timestamp) - Date.parse(result.snapshots[0].timestamp);
		expect(Math.round(firstGap / weekMs)).toBe(1);
	});

	it("caps the full-history reconstruction for very old repositories", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: ["2000-01-01T00:00:00Z", "2026-06-01T00:00:00Z"] })],
			repos: [repoTotal({ fullName: "user/a", stars: 2 })],
			maxPoints: 0,
			now: NOW,
		});

		expect(result.snapshots).toHaveLength(365);
	});

	it("honors a maxPoints value above the legacy 30-point limit", () => {
		const result = buildStarHistory({
			repoStargazers: [repoStargazers({ fullName: "user/a", dates: ["2024-01-01T00:00:00Z", "2026-06-01T00:00:00Z"] })],
			repos: [repoTotal({ fullName: "user/a", stars: 2 })],
			maxPoints: 50,
			now: NOW,
		});

		expect(result.snapshots).toHaveLength(50);
	});
});
