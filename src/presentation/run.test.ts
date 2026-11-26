import { ChartCurve, ChartRange, type Config } from "@config/types";
import { toRepositoryFullName } from "@domain/brands";
import { EMPTY_SUMMARY } from "@domain/comparison";
import type { ForecastData } from "@domain/forecast";
import { ForecastMethod, ForecastSource } from "@domain/forecast";
import { deltaIndicator } from "@domain/formatting";
import type { StargazerDiffResult } from "@domain/stargazers";
import { getTranslations, LOCALES, type Locale } from "@i18n";
import { makeComparisonResults, makeConfig, makeMultiRepoHistory, makeRepoResult } from "@shared/tests";
import { describe, expect, it } from "vitest";
import type { ChartHistories } from "./charts";
import { generateCsvReport } from "./csv";
import { type RenderedRun, renderEmptyRun, renderRun } from "./run";

const STORED = makeMultiRepoHistory({
	snapshots: [
		{ "user/repo-a": 10, "user/repo-b": 5 },
		{ "user/repo-a": 60, "user/repo-b": 40 },
	],
	stepDays: 10,
});

const RECONSTRUCTED = makeMultiRepoHistory({
	snapshots: [
		{ "user/repo-a": 20, "user/repo-b": 10 },
		{ "user/repo-a": 40, "user/repo-b": 20 },
		{ "user/repo-a": 60, "user/repo-b": 40 },
	],
	stepDays: 30,
});

function chartHistories(aggregate = RECONSTRUCTED): ChartHistories {
	return { aggregate, forRepo: () => aggregate, reconstructedForRepo: () => aggregate };
}

const NOW = new Date("2026-03-04T12:00:00.000Z");

function render(config = makeConfig({ includeCharts: true, topRepos: 2 })): RenderedRun {
	return renderRun({
		config,
		results: makeComparisonResults(),
		baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
		chartHistories: chartHistories(),
		storedHistory: STORED,
		stargazerDiff: null,
		forecastData: null,
		now: NOW,
	});
}

describe("renderRun", () => {
	it("returns every artefact a run publishes", () => {
		const rendered = render();

		expect(rendered.markdown).toContain("# Star Tracker Report");
		expect(rendered.html).toContain("<!DOCTYPE html>");
		expect(rendered.csv).toContain("repository");
		expect(rendered.badge).toContain("<svg");
		expect(rendered.charts.length).toBeGreaterThan(0);
	});

	it("dates the two Reports identically, because both read one model", () => {
		const rendered = render();
		const dateIn = (report: string): string | undefined => report.match(/\d{4}-\d{2}-\d{2}/)?.[0];

		expect(dateIn(rendered.markdown)).toBe(dateIn(rendered.html));
	});

	it("stamps both footers from the same clock read", () => {
		const rendered = render();
		const stampIn = (report: string): string | undefined => report.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0];

		expect(stampIn(rendered.markdown)).toBe(NOW.toISOString());
		expect(stampIn(rendered.html)).toBe(NOW.toISOString());
	});

	it("dates the header and the footer from that one read, so they cannot straddle midnight", () => {
		const now = new Date("2026-03-04T23:59:59.999Z");
		const rendered = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 2 }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
			now,
		});

		for (const report of [rendered.markdown, rendered.html]) {
			expect(report).toContain("2026-03-04T23:59:59.999Z");
			expect(report).toContain("2026-03-04");
			expect(report).not.toContain("2026-03-05");
		}
	});

	it("measures Velocity from the stored history, never from the chart history", () => {
		const config = makeConfig({ includeCharts: true, velocityMetrics: true });
		const rendered = renderRun({
			config,
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
			now: NOW,
		});

		expect(rendered.markdown).toContain("**Stars per day:** 8.5");
		expect(rendered.html).toContain("<strong>Stars per day:</strong> 8.5<");
		expect(rendered.markdown).not.toContain("**Stars per day:** 40");
	});

	it("charts exactly the Top Repositories the Report names, with no list passed in", () => {
		const rendered = render(makeConfig({ includeCharts: true, topRepos: 1 }));
		const perRepoCharts = rendered.charts
			.map((chart) => chart.filename)
			.filter((filename) => filename.startsWith("user-"));

		expect(perRepoCharts).toHaveLength(1);
		expect(rendered.markdown).toContain(perRepoCharts[0]);
	});

	it("draws the per-repo email chart from that repo, not from the aggregate", () => {
		const config = makeConfig({ includeCharts: true, topRepos: 2 });
		const params = {
			config,
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
			now: new Date("2026-03-04T12:00:00Z"),
		};
		const shared = renderRun({ ...params, chartHistories: chartHistories() });
		const perRepo = renderRun({
			...params,
			chartHistories: {
				aggregate: RECONSTRUCTED,
				forRepo: () => STORED,
				reconstructedForRepo: () => STORED,
			},
		});

		expect(perRepo.html).not.toBe(shared.html);
	});

	it("never links a per-repo Chart the run did not draw", () => {
		const rendered = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 2 }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: {
				aggregate: RECONSTRUCTED,
				forRepo: () => ({ snapshots: [] }),
				reconstructedForRepo: () => null,
			},
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
		});
		const drawn = rendered.charts.map((chart) => chart.filename);

		expect(drawn).not.toContain("user-repo-a.svg");
		expect(rendered.markdown).toContain("star-history.svg");
		expect(rendered.markdown).not.toContain("user-repo-a.svg");
	});

	it("links every per-repo Forecast Chart it drew, and draws none it cannot fit", () => {
		const forecastData: ForecastData = {
			aggregate: {
				forecasts: [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 70 }] }],
			},
			repos: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					source: ForecastSource.OWN,
					forecasts: [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 40 }] }],
				},
				{
					repoFullName: toRepositoryFullName("user/repo-b"),
					source: ForecastSource.AGGREGATE,
					forecasts: [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 30 }] }],
				},
			],
		};
		const rendered = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 2 }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData,
		});
		const drawn = rendered.charts.map((chart) => chart.filename).filter((filename) => filename.startsWith("forecast-"));

		expect(drawn).toEqual(["forecast-user-repo-a.svg"]);
		expect(rendered.markdown).toContain("forecast-user-repo-a.svg");
		expect(rendered.markdown).not.toContain("forecast-user-repo-b.svg");
	});

	it("agrees between the two Reports on whether the comparison Chart appears", () => {
		const withTopRepos = render();
		const withoutTopRepos = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 2 }),
			results: makeComparisonResults({ repos: [] }),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
		});

		expect(withTopRepos.markdown).toContain("comparison.svg");
		expect(withTopRepos.html).toContain("quickchart.io");
		expect(withoutTopRepos.markdown).not.toContain("comparison.svg");
		expect(withoutTopRepos.charts.map((chart) => chart.filename)).not.toContain("comparison.svg");
	});

	it("produces no charts when they are turned off", () => {
		expect(render(makeConfig({ includeCharts: false })).charts).toEqual([]);
	});
});

describe("the two Report dialects stay in step", () => {
	const t = getTranslations("en");
	const stargazerDiff: StargazerDiffResult = {
		totalNew: 1,
		entries: [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				newStargazers: [{ login: "ada", avatarUrl: "", profileUrl: "", starredAt: "2026-01-02T00:00:00Z" }],
			},
		],
	};
	const forecastData: ForecastData = {
		aggregate: {
			forecasts: [
				{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 70 }] },
				{
					method: ForecastMethod.WEIGHTED_MOVING_AVERAGE,
					points: [{ weekOffset: 1, predicted: 68 }],
				},
			],
		},
		repos: [],
	};
	const withRepoForecast: ForecastData = {
		...forecastData,
		repos: [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				source: ForecastSource.OWN,
				forecasts: forecastData.aggregate.forecasts,
			},
		],
	};
	const withRemoved = makeComparisonResults({
		repos: [
			makeRepoResult({ name: "kept", overrides: { current: 60, delta: 10 } }),
			makeRepoResult({ name: "fresh", overrides: { current: 7, previous: null, isNew: true } }),
			makeRepoResult({ name: "gone", overrides: { current: 0, previous: 3, delta: -3, isRemoved: true } }),
		],
	});

	const SECTIONS = [
		{ name: "new repositories", heading: t.report.newRepositories, results: withRemoved },
		{ name: "removed repositories", heading: t.report.removedRepositories, results: withRemoved },
		{ name: "star trend", heading: t.report.starTrend },
		{ name: "comparison chart", heading: t.report.byRepository },
		{ name: "per-repo charts", heading: t.report.individualRepoCharts },
		{ name: "stargazers", heading: t.stargazers.sectionTitle, stargazerDiff },
		{ name: "forecast", heading: t.forecast.sectionTitle, forecastData },
		{
			name: "per-repo forecasts",
			heading: t.forecast.byRepository,
			forecastData: withRepoForecast,
			config: makeConfig({ includeCharts: false }),
		},
		{
			name: "velocity",
			heading: t.velocity.sectionTitle,
			config: makeConfig({ includeCharts: true, topRepos: 2, velocityMetrics: true }),
		},
	];

	it.each(SECTIONS)(
		"renders the $name section in both the markdown and the HTML report",
		({ heading, results, stargazerDiff: diff, forecastData: forecast, config }) => {
			const rendered = renderRun({
				config: config ?? makeConfig({ includeCharts: true, topRepos: 2 }),
				results: results ?? makeComparisonResults(),
				baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
				chartHistories: chartHistories(),
				storedHistory: STORED,
				stargazerDiff: diff ?? null,
				forecastData: forecast ?? null,
			});

			expect(rendered.markdown).toContain(heading);
			expect(rendered.html).toContain(heading);
		},
	);

	const MOVEMENTS = [
		{
			name: "a first run",
			results: makeComparisonResults({
				repos: [
					makeRepoResult({ name: "repo-a", overrides: { current: 60, previous: null, isNew: true } }),
					makeRepoResult({ name: "repo-b", overrides: { current: 40, previous: null, isNew: true } }),
				],
				summary: { totalStars: 100, totalPrevious: 0, totalDelta: 0, newStars: 0, lostStars: 0, changed: true },
			}),
			baselineSnapshotTimestamp: null,
		},
		{
			name: "a Run where nothing moved",
			results: makeComparisonResults({
				repos: [makeRepoResult({ name: "repo-a", overrides: { current: 60, previous: 60 } })],
				summary: { totalStars: 60, totalPrevious: 60, totalDelta: 0, newStars: 0, lostStars: 0, changed: false },
			}),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
		},
		{
			name: "a Run whose only movement is a rename",
			results: makeComparisonResults({
				repos: [
					makeRepoResult({ name: "kept", overrides: { current: 60, previous: 60 } }),
					makeRepoResult({ name: "fresh", overrides: { current: 7, previous: null, isNew: true } }),
					makeRepoResult({ name: "gone", overrides: { current: 0, previous: 7, delta: -7, isRemoved: true } }),
				],
				summary: { totalStars: 67, totalPrevious: 67, totalDelta: 0, newStars: 0, lostStars: 7, changed: true },
			}),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
		},
		{
			name: "a Run with no repositories",
			results: makeComparisonResults({
				repos: [],
				summary: { totalStars: 0, totalPrevious: 0, totalDelta: 0, newStars: 0, lostStars: 0, changed: false },
			}),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
		},
	];
	const ALWAYS_PRESENT = [
		{ name: "repository table", marker: t.report.trend },
		{ name: "Summary", marker: t.report.starsLost },
	];

	it.each(MOVEMENTS.flatMap((movement) => ALWAYS_PRESENT.map((section) => ({ movement, section }))))(
		"prints the $section.name in both Reports for $movement.name",
		({ movement, section }) => {
			const rendered = renderRun({
				config: makeConfig({ includeCharts: false }),
				results: movement.results,
				baselineSnapshotTimestamp: movement.baselineSnapshotTimestamp,
				chartHistories: chartHistories(),
				storedHistory: STORED,
				stargazerDiff: null,
				forecastData: null,
			});

			expect(rendered.markdown).toContain(section.marker);
			expect(rendered.html).toContain(section.marker);
		},
	);

	it("omits every optional section from both when the model says it is absent", () => {
		const rendered = renderRun({
			config: makeConfig({ includeCharts: false }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories({ snapshots: [] }),
			storedHistory: { snapshots: [] },
			stargazerDiff: null,
			forecastData: null,
		});

		for (const heading of [
			t.report.starTrend,
			t.stargazers.sectionTitle,
			t.forecast.sectionTitle,
			t.velocity.sectionTitle,
		]) {
			expect(rendered.markdown).not.toContain(heading);
			expect(rendered.html).not.toContain(heading);
		}
	});
});

describe("a run speaks its locale throughout", () => {
	const PRODUCT_NAME = "GitHub Star Tracker";
	const MIN_FRAGMENT_LENGTH = 3;
	const forecasts = [
		{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 70 }] },
		{ method: ForecastMethod.WEIGHTED_MOVING_AVERAGE, points: [{ weekOffset: 1, predicted: 68 }] },
	];
	const forecastData: ForecastData = {
		aggregate: { forecasts },
		repos: [{ repoFullName: toRepositoryFullName("user/repo-a"), source: ForecastSource.OWN, forecasts }],
	};
	const stargazerDiff: StargazerDiffResult = {
		totalNew: 1,
		entries: [
			{
				repoFullName: toRepositoryFullName("user/repo-a"),
				newStargazers: [{ login: "ada", avatarUrl: "", profileUrl: "", starredAt: "2026-01-02T00:00:00Z" }],
			},
		],
		sampledRepos: [toRepositoryFullName("user/huge")],
	};
	const results = makeComparisonResults({
		repos: [
			makeRepoResult({ name: "repo-a", overrides: { current: 60, delta: 10 } }),
			makeRepoResult({ name: "repo-b", overrides: { current: 40, delta: -3 } }),
			makeRepoResult({ name: "fresh", overrides: { current: 7, previous: null, isNew: true } }),
			makeRepoResult({ name: "gone", overrides: { current: 0, previous: 3, delta: -3, isRemoved: true } }),
		],
	});

	const flatten = (bundle: object): Record<string, string> =>
		Object.fromEntries(
			Object.entries(bundle).flatMap(([key, value]) =>
				typeof value === "object" && value !== null
					? Object.entries(flatten(value)).map(([leaf, text]) => [`${key}.${leaf}`, text])
					: [[key, String(value)]],
			),
		);

	const englishOnlyText = (locale: Locale): string[] => {
		const translated = flatten(getTranslations(locale));

		return Object.entries(flatten(getTranslations("en")))
			.filter(([path, text]) => translated[path] !== text)
			.flatMap(([, text]) => text.split(/\{\w+\}/))
			.map((fragment) => fragment.trim())
			.filter((fragment) => fragment.length >= MIN_FRAGMENT_LENGTH);
	};

	interface LeaksAnyParams {
		text: string;
		fragments: string[];
	}

	const leaksAny = ({ text, fragments }: LeaksAnyParams): string[] =>
		fragments.filter((fragment) =>
			new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape(fragment)}(?![\\p{L}\\p{N}])`, "u").test(text),
		);

	const everythingRendered = (rendered: RenderedRun): string =>
		[
			rendered.markdown,
			rendered.html,
			rendered.badge,
			rendered.emailSubject,
			...rendered.charts.map((chart) => chart.svg),
			...[...rendered.html.matchAll(/quickchart\.io\/chart\?[^"]+/g)].map((match) => decodeURIComponent(match[0])),
		]
			.join("\n")
			.replaceAll(PRODUCT_NAME, "");

	it("finds an English phrase standing on its own and ignores one inside a longer word", () => {
		expect(leaksAny({ text: "a Star History b", fragments: ["Star History", "Method"] })).toEqual(["Star History"]);
		expect(leaksAny({ text: "Totale Stelle", fragments: ["Total"] })).toEqual([]);
	});

	it.each(LOCALES.filter((locale) => locale !== "en"))("prints no English text in the %s run", (locale) => {
		const rendered = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 2, velocityMetrics: true, chartTrendLine: true, locale }),
			results,
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff,
			forecastData,
			now: NOW,
		});
		const text = everythingRendered(rendered);
		const fragments = englishOnlyText(locale);

		expect(fragments.length).toBeGreaterThan(0);
		expect(text).toContain(getTranslations(locale).report.starTrend);
		expect(rendered.charts.map((chart) => chart.filename)).toContain("forecast-user-repo-a.svg");
		expect(leaksAny({ text, fragments })).toEqual([]);
	});
});

describe("renderEmptyRun", () => {
	it("says why there is nothing to report, in the run locale", () => {
		const english = renderEmptyRun(makeConfig());
		const spanish = renderEmptyRun(makeConfig({ locale: "es" }));

		expect(english.markdown).toBe(getTranslations("en").report.noRepositories);
		expect(spanish.markdown).toBe(getTranslations("es").report.noRepositories);
		expect(english.html).toContain(getTranslations("en").report.noRepositories);
	});

	it("emits a CSV header, so report-csv has one shape on every path", () => {
		expect(renderEmptyRun(makeConfig()).csv).toBe(generateCsvReport({ repos: [], summary: EMPTY_SUMMARY }));
	});

	it("draws no charts and a zero badge", () => {
		const rendered = renderEmptyRun(makeConfig());

		expect(rendered.charts).toEqual([]);
		expect(rendered.badge).toContain("<title>Total Stars: \u2605 0</title>");
	});
});

describe("the Notification subject", () => {
	it("carries the total and the signed delta", () => {
		const { summary } = makeComparisonResults();
		const rendered = render();

		expect(rendered.emailSubject).toContain(getTranslations("en").email.subject);
		expect(rendered.emailSubject).toContain(String(summary.totalStars));
		expect(rendered.emailSubject).toContain(deltaIndicator(summary.totalDelta));
	});

	it("follows the run locale", () => {
		const spanish = renderRun({
			config: makeConfig({ includeCharts: true, locale: "es" }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
		});

		expect(spanish.emailSubject).toContain(getTranslations("es").email.subject);
		expect(spanish.emailSubject).not.toContain(getTranslations("en").email.subject);
	});
});

describe("both chart systems honour the options they share", () => {
	const SHARED_OPTIONS: { name: string; changed: Partial<Config> }[] = [
		{ name: "chart-smoothing", changed: { chartSmoothing: false } },
		{ name: "chart-curve", changed: { chartCurve: ChartCurve.CATMULL_ROM } },
		{ name: "chart-show-points", changed: { chartShowPoints: false } },
		{ name: "chart-begin-at-zero", changed: { chartBeginAtZero: true } },
		{ name: "chart-range", changed: { chartRange: ChartRange.D30 } },
		{ name: "chart-line-width", changed: { chartLineWidth: 7 } },
		{ name: "chart-line-color", changed: { chartLineColor: "#6b63ff" } },
	];

	function outputs(overrides: Partial<Config>) {
		const rendered = renderRun({
			config: makeConfig({ includeCharts: true, topRepos: 1, ...overrides }),
			results: makeComparisonResults(),
			baselineSnapshotTimestamp: "2026-01-01T00:00:00Z",
			chartHistories: chartHistories(),
			storedHistory: STORED,
			stargazerDiff: null,
			forecastData: null,
		});

		return {
			svg: rendered.charts.map((chart) => chart.svg).join(""),
			email: [...rendered.html.matchAll(/quickchart\.io\/chart\?[^"]+/g)]
				.map((match) => decodeURIComponent(match[0]))
				.join(""),
		};
	}

	it.each(SHARED_OPTIONS)("$name reaches the data-branch SVG and the email chart alike", ({ changed }) => {
		const base = outputs({});
		const altered = outputs(changed);

		expect(altered.svg).not.toBe(base.svg);
		expect(altered.email).not.toBe(base.email);
	});

	it("collapses rounded-step onto monotone for email, and only for email", () => {
		const monotone = outputs({ chartCurve: ChartCurve.MONOTONE });
		const roundedStep = outputs({ chartCurve: ChartCurve.ROUNDED_STEP });

		expect(roundedStep.svg).not.toBe(monotone.svg);
		expect(roundedStep.email).toBe(monotone.email);
	});
});
