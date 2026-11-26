import { describe, expect, it } from "vitest";
import { toRepositoryFullName } from "./brands";
import type { ForecastData } from "./forecast";
import { computeForecast, ForecastMethod, ForecastSource } from "./forecast";
import type { History, SnapshotRepo } from "./types";

function expectForecast(result: ForecastData | null): ForecastData {
	expect(result).not.toBeNull();
	return result ?? { aggregate: { forecasts: [] }, repos: [] };
}

describe("computeForecast", () => {
	it("returns null with fewer than 3 snapshots", () => {
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01", totalStars: 10, repos: [] },
				{ timestamp: "2026-01-08", totalStars: 20, repos: [] },
			],
		};

		const result = computeForecast({ history, topRepoNames: [], historyForRepo: () => null });

		expect(result).toBeNull();
	});

	it("computes aggregate forecast with known linear data", () => {
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01", totalStars: 100, repos: [] },
				{ timestamp: "2026-01-08", totalStars: 110, repos: [] },
				{ timestamp: "2026-01-15", totalStars: 120, repos: [] },
			],
		};

		const result = expectForecast(computeForecast({ history, topRepoNames: [], historyForRepo: () => null }));

		expect(result.aggregate.forecasts).toHaveLength(2);

		const lrForecast = result.aggregate.forecasts.find(
			(forecast) => forecast.method === ForecastMethod.LINEAR_REGRESSION,
		);
		expect(lrForecast).toBeDefined();
		expect(lrForecast?.points).toHaveLength(4);
		expect(lrForecast?.points[0].predicted).toBe(130);
		expect(lrForecast?.points[1].predicted).toBe(140);

		const wmaForecast = result.aggregate.forecasts.find(
			(forecast) => forecast.method === ForecastMethod.WEIGHTED_MOVING_AVERAGE,
		);
		expect(wmaForecast).toBeDefined();
		expect(wmaForecast?.points[0].predicted).toBe(130);
	});

	it("computes per-repo forecasts", () => {
		const history: History = {
			snapshots: [
				{
					timestamp: "2026-01-01",
					totalStars: 100,
					repos: [{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 50 }],
				},
				{
					timestamp: "2026-01-08",
					totalStars: 110,
					repos: [{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 55 }],
				},
				{
					timestamp: "2026-01-15",
					totalStars: 120,
					repos: [{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars: 60 }],
				},
			],
		};

		const result = expectForecast(
			computeForecast({ history, topRepoNames: [toRepositoryFullName("user/repo-a")], historyForRepo: () => null }),
		);

		expect(result.repos).toHaveLength(1);
		expect(result.repos[0].repoFullName).toBe("user/repo-a");
		expect(result.repos[0].forecasts.map((forecast) => forecast.points[0].predicted)).toEqual([65, 65]);
	});

	it("fits a repository only to the Snapshots that hold it, never to a zero where it is missing", () => {
		const holding = (stars: number): SnapshotRepo[] => [
			{ fullName: toRepositoryFullName("user/repo-a"), name: "repo-a", owner: "user", stars },
		];
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01T00:00:00Z", totalStars: 100, repos: holding(50) },
				{ timestamp: "2026-01-08T00:00:00Z", totalStars: 110, repos: [] },
				{ timestamp: "2026-01-15T00:00:00Z", totalStars: 120, repos: holding(64) },
				{ timestamp: "2026-01-22T00:00:00Z", totalStars: 130, repos: holding(71) },
			],
		};

		const result = expectForecast(
			computeForecast({ history, topRepoNames: [toRepositoryFullName("user/repo-a")], historyForRepo: () => null }),
		);

		expect(result.repos[0].forecasts.map((forecast) => forecast.points[0].predicted)).toEqual([78, 78]);
	});

	it("fits a repository the Stored History met late from its first Snapshot, not from the zeros before it joined (#148)", () => {
		const late = (stars: number): SnapshotRepo[] => [
			{ fullName: toRepositoryFullName("user/late"), name: "late", owner: "user", stars },
		];
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01T00:00:00Z", totalStars: 500, repos: [] },
				{ timestamp: "2026-01-08T00:00:00Z", totalStars: 500, repos: [] },
				{ timestamp: "2026-01-15T00:00:00Z", totalStars: 500, repos: [] },
				{ timestamp: "2026-01-22T00:00:00Z", totalStars: 600, repos: late(100) },
				{ timestamp: "2026-01-29T00:00:00Z", totalStars: 610, repos: late(110) },
				{ timestamp: "2026-02-05T00:00:00Z", totalStars: 620, repos: late(120) },
			],
		};

		const result = expectForecast(
			computeForecast({ history, topRepoNames: [toRepositoryFullName("user/late")], historyForRepo: () => null }),
		);

		expect(result.repos).toHaveLength(1);
		for (const forecast of result.repos[0].forecasts) {
			expect(forecast.points.map((point) => point.predicted)).toEqual([130, 140, 150, 160]);
		}
	});

	it.each([
		{ label: "two", heldBy: 2 },
		{ label: "none", heldBy: 0 },
	])("leaves out a repository that $label of the Snapshots hold, fewer than a Forecast needs", ({ heldBy }) => {
		const history: History = {
			snapshots: Array.from({ length: 4 }, (_, index) => ({
				timestamp: new Date(Date.UTC(2026, 0, 1 + index * 7)).toISOString(),
				totalStars: 100 + index,
				repos:
					index >= 4 - heldBy
						? [{ fullName: toRepositoryFullName("user/young"), name: "young", owner: "user", stars: 10 + index }]
						: [],
			})),
		};

		const result = expectForecast(
			computeForecast({ history, topRepoNames: [toRepositoryFullName("user/young")], historyForRepo: () => null }),
		);

		expect(result.aggregate.forecasts).toHaveLength(2);
		expect(result.repos).toEqual([]);
	});

	it("projects calendar weeks regardless of snapshot spacing (#143)", () => {
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01", totalStars: 100, repos: [] },
				{ timestamp: "2026-01-29", totalStars: 380, repos: [] },
				{ timestamp: "2026-02-26", totalStars: 660, repos: [] },
			],
		};

		const result = expectForecast(computeForecast({ history, topRepoNames: [], historyForRepo: () => null }));

		for (const forecast of result.aggregate.forecasts) {
			expect(forecast.points[0].predicted).toBe(730);
			expect(forecast.points[3].predicted).toBe(940);
		}
	});

	it("clamps predictions to non-negative integers", () => {
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01", totalStars: 5, repos: [] },
				{ timestamp: "2026-01-08", totalStars: 3, repos: [] },
				{ timestamp: "2026-01-15", totalStars: 1, repos: [] },
			],
		};

		const result = expectForecast(computeForecast({ history, topRepoNames: [], historyForRepo: () => null }));

		for (const forecast of result.aggregate.forecasts) {
			for (const point of forecast.points) {
				expect(point.predicted).toBeGreaterThanOrEqual(0);
				expect(Number.isInteger(point.predicted)).toBe(true);
			}
		}
	});

	it("fits a Top Repository to its own history, not to the aggregate lead-in", () => {
		const day = (index: number): string => new Date(Date.UTC(2020, 0, 1 + index)).toISOString();
		const young = toRepositoryFullName("user/young");
		const aggregate: History = {
			snapshots: Array.from({ length: 6 }, (_, index) => ({
				timestamp: day(index * 400),
				totalStars: index === 5 ? 300 : 0,
				repos: [{ fullName: young, name: "young", owner: "user", stars: index === 5 ? 300 : 0 }],
			})),
		};
		const own: History = {
			snapshots: Array.from({ length: 6 }, (_, index) => ({
				timestamp: day(2000 + index * 12),
				totalStars: index * 60,
				repos: [{ fullName: young, name: "young", owner: "user", stars: index * 60 }],
			})),
		};

		const fromAggregate = expectForecast(
			computeForecast({ history: aggregate, topRepoNames: [young], historyForRepo: () => null }),
		);
		const fromOwn = expectForecast(
			computeForecast({ history: aggregate, topRepoNames: [young], historyForRepo: () => own }),
		);

		const weekFour = (data: ForecastData): number => data.repos[0].forecasts[0].points[3].predicted;

		expect(weekFour(fromAggregate)).toBeLessThan(320);
		expect(weekFour(fromOwn)).toBeGreaterThan(400);
	});

	it("falls back to the aggregate when a repository has too little history of its own", () => {
		const repo = toRepositoryFullName("user/a");
		const withRepo = (stars: number) => [{ fullName: repo, name: "a", owner: "user", stars }];
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01T00:00:00Z", totalStars: 10, repos: withRepo(10) },
				{ timestamp: "2026-01-08T00:00:00Z", totalStars: 20, repos: withRepo(20) },
				{ timestamp: "2026-01-15T00:00:00Z", totalStars: 30, repos: withRepo(30) },
			],
		};
		const thin: History = {
			snapshots: [
				{ timestamp: "2026-02-01T00:00:00Z", totalStars: 900, repos: withRepo(900) },
				{ timestamp: "2026-02-02T00:00:00Z", totalStars: 990, repos: withRepo(990) },
			],
		};

		const withFallback = expectForecast(computeForecast({ history, topRepoNames: [repo], historyForRepo: () => thin }));
		const withoutOwnHistory = expectForecast(
			computeForecast({ history, topRepoNames: [repo], historyForRepo: () => null }),
		);

		expect(withFallback.repos[0]).toEqual(withoutOwnHistory.repos[0]);
		expect(withFallback.repos[0].forecasts[0].points[0].predicted).toBe(40);
	});

	it("reports which history each repository was fitted to", () => {
		const reposAt = (step: number): SnapshotRepo[] => [
			{ fullName: toRepositoryFullName("user/a"), name: "a", owner: "user", stars: step * 10 },
			{ fullName: toRepositoryFullName("user/b"), name: "b", owner: "user", stars: step * 20 },
		];
		const history: History = {
			snapshots: [
				{ timestamp: "2026-01-01T00:00:00Z", totalStars: 30, repos: reposAt(1) },
				{ timestamp: "2026-01-08T00:00:00Z", totalStars: 60, repos: reposAt(2) },
				{ timestamp: "2026-01-15T00:00:00Z", totalStars: 90, repos: reposAt(3) },
			],
		};

		const result = expectForecast(
			computeForecast({
				history,
				topRepoNames: [toRepositoryFullName("user/a"), toRepositoryFullName("user/b")],
				historyForRepo: (repoFullName) => (repoFullName === "user/a" ? history : null),
			}),
		);

		expect(result.repos[0].source).toBe(ForecastSource.OWN);
		expect(result.repos[1].source).toBe(ForecastSource.AGGREGATE);
	});
});
