import type { Config } from "@config/types";
import { toRepositoryFullName } from "@domain/brands";
import { FORECAST_WEEKS } from "@domain/constants";
import type { ForecastData } from "@domain/forecast";
import { ForecastMethod, ForecastSource } from "@domain/forecast";
import type { StargazerDiffResult } from "@domain/stargazers";
import type { History } from "@domain/types";
import { getTranslations } from "@i18n";
import { makeComparisonResults, makeConfig, makeHistory, makeRepoResult } from "@shared/tests";
import { describe, expect, it } from "vitest";
import { buildForecastTable, buildReportModel, type ReportModel, StargazerOutcome } from "./report-model";
import { perRepoChartFile, perRepoForecastChartFile, type ReportParams } from "./shared";

const forecastData: ForecastData = {
	aggregate: {
		forecasts: [
			{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 160 }] },
			{
				method: ForecastMethod.WEIGHTED_MOVING_AVERAGE,
				points: [{ weekOffset: 1, predicted: 155 }],
			},
		],
	},
	repos: [],
};

interface ModelOfParams extends Partial<Omit<ReportParams, "config">> {
	config?: Partial<Config>;
}

const NOW = new Date("2026-03-04T12:00:00Z");
const NO_HISTORY: History = { snapshots: [] };

function drawnFor({ results, forecastData }: Pick<ReportParams, "results" | "forecastData">): Set<string> {
	const names = [
		...results.repos.map((repo) => repo.fullName),
		...(forecastData?.repos ?? []).map((repo) => repo.repoFullName),
	];

	return new Set(names.flatMap((name) => [perRepoChartFile(name), perRepoForecastChartFile(name)]));
}

function reportParamsOf(params: ModelOfParams = {}): ReportParams {
	const { config, ...overrides } = params;
	const history = overrides.history ?? NO_HISTORY;
	const results = overrides.results ?? makeComparisonResults();
	const forecastData = overrides.forecastData ?? null;

	return {
		config: makeConfig(config),
		results,
		baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
		history,
		velocityHistory: NO_HISTORY,
		stargazerDiff: null,
		forecastData,
		now: NOW,
		chartHistories: { aggregate: history, forRepo: () => history, reconstructedForRepo: () => history },
		drawn: drawnFor({ results, forecastData }),
		...overrides,
	};
}

function modelOf(params: ModelOfParams = {}): ReportModel {
	return buildReportModel(reportParamsOf(params));
}

describe("buildReportModel", () => {
	describe("run identity", () => {
		it("dates the run and the Baseline Snapshot it is measured against", () => {
			const model = modelOf({ now: new Date("2026-03-04T23:59:59.999Z") });

			expect(model.baselineSnapshotDate).toBe("2026-01-01");
			expect(model.now).toBe("2026-03-04");
			expect(model.generatedAt).toBe("2026-03-04T23:59:59.999Z");
			expect(model.isFirstRun).toBe(false);
		});

		it("marks a missing Baseline Snapshot as the first run", () => {
			const model = modelOf({ baselineSnapshotTimestamp: null });

			expect(model.isFirstRun).toBe(true);
			expect(model.baselineSnapshotDate).toBe(getTranslations("en").report.firstRun);
		});

		it("reads the first run off the Baseline Snapshot, not off the rendered date", () => {
			const model = modelOf({ baselineSnapshotTimestamp: getTranslations("en").report.firstRun });

			expect(model.isFirstRun).toBe(false);
		});
	});

	describe("Top Repositories", () => {
		const results = makeComparisonResults({
			repos: [
				makeRepoResult({ name: "small", overrides: { current: 5, delta: 1 } }),
				makeRepoResult({ name: "large", overrides: { current: 90, delta: -4 } }),
				makeRepoResult({ name: "gone", overrides: { current: 0, isRemoved: true } }),
				makeRepoResult({ name: "middling", overrides: { current: 40, delta: 0 } }),
			],
		});

		it("ranks by Star Count and drops Removed Repositories", () => {
			const model = modelOf({ results });

			expect(model.sorted.map((repo) => repo.name)).toEqual(["large", "middling", "small"]);
			expect(model.topRepos.map((repo) => repo.fullName)).toEqual(["user/large", "user/middling", "user/small"]);
			expect(model.removedRepos.map((repo) => repo.name)).toEqual(["gone"]);
		});

		it("carries each top repository Star Count and Delta", () => {
			expect(modelOf({ results }).topRepos).toEqual([
				{ fullName: "user/large", current: 90, delta: -4 },
				{ fullName: "user/middling", current: 40, delta: 0 },
				{ fullName: "user/small", current: 5, delta: 1 },
			]);
		});

		it("cuts the set at the requested limit", () => {
			expect(modelOf({ results, config: { topRepos: 2 } }).topRepos.map((repo) => repo.fullName)).toEqual([
				"user/large",
				"user/middling",
			]);
		});

		it("does not reorder the results it was handed", () => {
			const names = results.repos.map((repo) => repo.name);
			modelOf({ results });

			expect(results.repos.map((repo) => repo.name)).toEqual(names);
		});
	});

	describe("chart history", () => {
		it("is plottable only with charts on and at least two snapshots", () => {
			const history = makeHistory({ starCounts: [10, 20] });
			const outcomes = [
				modelOf({ history, config: { includeCharts: true } }),
				modelOf({ history, config: { includeCharts: false } }),
				modelOf({ history: makeHistory({ starCounts: [10] }), config: { includeCharts: true } }),
			].map((model) => [model.chartHistory !== null, model.chartHistory]);

			expect(outcomes).toEqual([
				[true, history],
				[false, null],
				[false, null],
			]);
		});
	});

	describe("Stargazers", () => {
		const entry = {
			repoFullName: toRepositoryFullName("user/repo-a"),
			newStargazers: [{ login: "ada", avatarUrl: "", profileUrl: "", starredAt: "2026-01-02T00:00:00Z" }],
		};

		it("omits the section entirely when tracking is off", () => {
			expect(modelOf().stargazers).toBeNull();
			expect(modelOf({ stargazerDiff: null }).stargazers).toBeNull();
		});

		it("reports NEW when anything arrived and NONE when nothing did", () => {
			const withNew = modelOf({
				stargazerDiff: { entries: [entry], totalNew: 1 } satisfies StargazerDiffResult,
			});
			const withNone = modelOf({ stargazerDiff: { entries: [], totalNew: 0 } });

			expect(withNew.stargazers).toEqual({
				outcome: StargazerOutcome.NEW,
				totalNew: 1,
				entries: [entry],
				sampledRepos: [],
			});
			expect(withNone.stargazers?.outcome).toBe(StargazerOutcome.NONE);
		});

		it("carries the Sampled Repositories through", () => {
			const model = modelOf({
				stargazerDiff: { entries: [], totalNew: 0, sampledRepos: [toRepositoryFullName("user/huge")] },
			});

			expect(model.stargazers?.sampledRepos).toEqual(["user/huge"]);
		});
	});

	describe("Velocity", () => {
		const velocityHistory = makeHistory({ starCounts: [100, 200] });

		it("is absent unless the metrics are enabled and a stored history is supplied", () => {
			expect(modelOf({ velocityHistory }).velocity).toBeNull();
			expect(modelOf({ config: { velocityMetrics: true } }).velocity).toBeNull();
			expect(modelOf({ velocityHistory, config: { velocityMetrics: true } }).velocity).not.toBeNull();
		});

		it("measures Velocity from the stored history, never from the chart history", () => {
			const chartHistory = makeHistory({ starCounts: [100, 5_000], stepDays: 100 });

			const model = modelOf({
				history: chartHistory,
				velocityHistory,
				config: { includeCharts: true, velocityMetrics: true },
			});

			expect(model.chartHistory).toBe(chartHistory);
			expect(model.velocity?.starsPerDay).toBe(14.29);
		});

		it("resolves the next Milestone to a single present-or-absent value", () => {
			const growing = modelOf({ velocityHistory, config: { velocityMetrics: true } });
			const flat = modelOf({
				velocityHistory: makeHistory({ starCounts: [100, 100] }),
				config: { velocityMetrics: true },
			});

			expect(growing.velocity).toEqual({
				starsPerDay: 14.29,
				growthPercent: 100,
				nextMilestone: { days: 21, milestone: 500 },
			});
			expect(flat.velocity?.nextMilestone).toBeNull();
		});

		it("nests under the forecast only when there is a forecast", () => {
			expect(modelOf().velocityIsNested).toBe(false);
			expect(modelOf({ forecastData }).velocityIsNested).toBe(true);
		});
	});

	describe("per-repo forecasts", () => {
		const history = makeHistory({ starCounts: [100, 120, 150] });
		const withRepos: ForecastData = {
			...forecastData,
			repos: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					source: ForecastSource.OWN,
					forecasts: forecastData.aggregate.forecasts,
				},
			],
		};
		const chartHistories = {
			aggregate: history,
			forRepo: () => history,
			reconstructedForRepo: () => history,
		};

		it("is empty without a forecast", () => {
			expect(modelOf().perRepoForecasts).toEqual([]);
		});

		it("carries the history a drawn forecast chart was plotted from", () => {
			const model = modelOf({
				forecastData: withRepos,
				history,
				chartHistories,
				config: { includeCharts: true },
			});

			expect(model.perRepoForecasts).toHaveLength(1);
			expect(model.perRepoForecasts[0].chartHistory).toBe(history);
		});

		it("keeps the table but drops the history when no chart file was written", () => {
			const model = modelOf({
				forecastData: withRepos,
				history,
				chartHistories,
				config: { includeCharts: true },
				drawn: new Set(),
			});

			expect(model.perRepoForecasts[0].forecasts).toEqual(forecastData.aggregate.forecasts);
			expect(model.perRepoForecasts[0].chartHistory).toBeNull();
		});

		it("drops the history when charts are off", () => {
			const model = modelOf({
				forecastData: withRepos,
				history,
				chartHistories,
				config: { includeCharts: false },
			});

			expect(model.perRepoForecasts[0].chartHistory).toBeNull();
		});
	});
});

describe("buildForecastTable", () => {
	it("names every Forecast Method and always spans the full horizon", () => {
		const t = getTranslations("en");
		const table = buildForecastTable({
			title: "Aggregate",
			forecasts: forecastData.aggregate.forecasts,
			t,
		});

		expect(table.title).toBe("Aggregate");
		expect(table.weekHeaders).toHaveLength(FORECAST_WEEKS);
		expect(table.rows).toEqual([
			{ method: t.forecast.linearRegression, predicted: [160] },
			{ method: t.forecast.weightedMovingAverage, predicted: [155] },
		]);
	});
});
