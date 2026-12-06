import { DEFAULTS } from "@config/defaults";
import type { Config } from "@config/types";
import { ChartRange, ChartTheme } from "@config/types";
import { toRepositoryFullName } from "@domain/brands";
import type { ForecastData } from "@domain/forecast";
import { ForecastMethod, ForecastSource } from "@domain/forecast";
import { intlCode, trendIcon } from "@domain/formatting";
import type { StargazerDiffResult } from "@domain/stargazers";
import type { History } from "@domain/types";
import { getTranslations, LOCALES, type Locale } from "@i18n";
import { makeComparisonResults, makeConfig, makeHistory, makeMultiRepoHistory, makeRepoResult } from "@shared/tests";
import { describe, expect, it } from "vitest";
import { COLORS, DARK_PALETTE, LIGHT_PALETTE } from "./constants";
import { generateHtmlReport } from "./html";
import { buildReportModel } from "./report-model";
import { perRepoChartFile, perRepoForecastChartFile, type ReportParams } from "./shared";

const QUICKCHART_CONFIG = /https:\/\/quickchart\.io\/chart\?[^"]*&c=([^"]+)/g;
const IMG_TAG = /<img [^>]*>/g;
const IMG_SRC = / src="([^"]+)"/;
const AVATAR_HOST = "avatars.githubusercontent.com";

interface DeltaCellParams {
	color: string;
	delta: string;
}

function deltaCell({ color, delta }: DeltaCellParams): RegExp {
	return new RegExp(`color:${color};font-weight:600;">\\s*${delta.replace("+", "\\+")}\\s*</td>`);
}

interface RenderHtmlParams extends Partial<Omit<ReportParams, "config">> {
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

interface ReportParamsOfParams {
	config: Config;
	overrides: Partial<Omit<ReportParams, "config">>;
}

function reportParamsOf({ config, overrides }: ReportParamsOfParams): ReportParams {
	const history = overrides.history ?? NO_HISTORY;
	const results = overrides.results ?? makeComparisonResults();
	const forecastData = overrides.forecastData ?? null;

	return {
		config,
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

function renderHtml({ config, ...overrides }: RenderHtmlParams = {}): string {
	const resolved = makeConfig(config);

	return generateHtmlReport({
		config: resolved,
		model: buildReportModel(reportParamsOf({ config: resolved, overrides })),
	});
}

describe("generateHtmlReport", () => {
	const velocityHistory = makeHistory({ starCounts: [100, 200], stepDays: 10 });

	it("renders the velocity section when velocity-metrics is enabled", () => {
		const html = renderHtml({ velocityHistory, config: { velocityMetrics: true } });

		expect(html).toContain('<h2 style="font-size:18px;margin-bottom:12px;">🚀 Growth Velocity</h2>');
		expect(html).toContain("<li><strong>Stars per day:</strong> 10</li>");
	});

	it("renders velocity with only the daily rate when growth and the next Milestone are unavailable", () => {
		const flatHistory = makeHistory({ starCounts: [0, 0], stepDays: 10 });

		const html = renderHtml({ velocityHistory: flatHistory, config: { velocityMetrics: true } });

		expect(html).toContain("Growth Velocity");
		expect(html).toContain("Stars per day");
		expect(html).not.toContain("Growth:</strong>");
	});

	it("colours shrinking growth with the negative colour", () => {
		const decliningHistory = makeHistory({ starCounts: [200, 150], stepDays: 10 });

		const html = renderHtml({
			velocityHistory: decliningHistory,
			config: { velocityMetrics: true },
		});

		expect(html).toContain(`<span style="color:${COLORS.negative};">-25%</span>`);
	});

	it("nests velocity under the forecast section when both are present", () => {
		const forecastData: ForecastData = {
			aggregate: {
				forecasts: [
					{
						method: ForecastMethod.LINEAR_REGRESSION,
						points: [
							{ weekOffset: 1, predicted: 25 },
							{ weekOffset: 2, predicted: 27 },
							{ weekOffset: 3, predicted: 29 },
							{ weekOffset: 4, predicted: 31 },
						],
					},
				],
			},
			repos: [],
		};

		const html = renderHtml({
			velocityHistory,
			forecastData,
			config: { velocityMetrics: true },
		});

		expect(html).toContain('<h3 style="font-size:16px;margin-bottom:8px;">🚀 Growth Velocity</h3>');
		expect(html).not.toContain('<h2 style="font-size:18px;margin-bottom:12px;">🚀 Growth Velocity</h2>');
		expect(html.indexOf("Growth Forecast")).toBeLessThan(html.indexOf("Growth Velocity"));
		expect(html.indexOf("Growth Velocity")).toBeLessThan(html.indexOf("Aggregate Forecast"));
	});

	it("dresses the document from email-theme, never from chart-theme", () => {
		const html = renderHtml({
			config: { chartTheme: ChartTheme.LIGHT, emailTheme: ChartTheme.DARK },
		});

		expect(html).toContain('<meta name="color-scheme" content="dark">');
		expect(html).toContain(DARK_PALETTE.white);
		expect(html).not.toContain(LIGHT_PALETTE.white);
	});

	it("generates valid HTML structure", () => {
		const html = renderHtml();

		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain("</html>");
		expect(html).toContain("<table");
	});

	it.each([
		{ locale: "en", lang: "en-US" },
		{ locale: "es", lang: "es-ES" },
		{ locale: "ca", lang: "ca-ES" },
		{ locale: "it", lang: "it-IT" },
	] as const)("declares the language of the $locale report and titles it with its heading", ({ locale, lang }) => {
		const html = renderHtml({ config: { locale } });
		const heading = getTranslations(locale).report.title;

		expect(html).toContain(`<html lang="${lang}">`);
		expect(html).toContain(`<title>${heading}</title>`);
		expect(html).toContain(`<h1 style="margin:0;font-size:24px;">${heading}</h1>`);
		expect(html.indexOf("<title>")).toBeLessThan(html.indexOf("</head>"));
	});

	it("declares a language for every locale the bundles ship", () => {
		expect(LOCALES.map((locale) => intlCode(locale))).toEqual(["en-US", "es-ES", "ca-ES", "it-IT"]);
	});

	it("describes the star history, the forecast and the per-repo forecast charts instead of naming them", () => {
		const history = makeMultiRepoHistory({
			snapshots: [{ "user/repo-a": 20 }, { "user/repo-a": 23 }],
			stepDays: 1,
		});
		const forecasts = [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 2, predicted: 30 }] }];
		const html = renderHtml({
			history,
			forecastData: {
				aggregate: { forecasts },
				repos: [{ repoFullName: toRepositoryFullName("user/repo-a"), source: ForecastSource.OWN, forecasts }],
			},
			config: { includeCharts: true },
		});

		expect(html).toContain('alt="Star history from 2026-01-01 to 2026-01-02: 20 to 23 stars"');
		expect(html).toContain(
			'alt="Growth forecast from 2026-01-02 to 2026-01-16: 23 stars on 2026-01-02, projected to reach 30 by Linear Regression"',
		);
		expect(html).toContain(
			'alt="Growth forecast of user/repo-a from 2026-01-02 to 2026-01-16: 23 stars on 2026-01-02, projected to reach 30 by Linear Regression"',
		);
	});

	it("describes each chart in the language of the run, with the quote of Catalan escaped for HTML", () => {
		const history = makeMultiRepoHistory({
			snapshots: [{ "user/repo-a": 20 }, { "user/repo-a": 23 }],
			stepDays: 1,
		});

		const html = renderHtml({ history, config: { includeCharts: true, locale: "ca" } });

		expect(html).toContain('alt="Historial d&#39;estrelles del 2026-01-01 al 2026-01-02: de 20 a 23 estrelles"');
	});

	it("describes the window the email chart is drawn over", () => {
		const history = makeHistory({ starCounts: [10, 20, 30, 40, 50], stepDays: 30 });

		const html = renderHtml({ history, config: { includeCharts: true, chartRange: ChartRange.D30 } });

		expect(html).toContain('alt="Star history from 2026-04-01 to 2026-05-01: 40 to 50 stars"');
	});

	it("includes repo links", () => {
		const html = renderHtml();

		expect(html).toContain('href="https://github.com/user/repo-a"');
	});

	it("colours each Delta cell by its sign", () => {
		const html = renderHtml();

		expect(html).toMatch(deltaCell({ color: COLORS.positive, delta: "+5" }));
		expect(html).toMatch(deltaCell({ color: COLORS.negative, delta: "-2" }));
	});

	it("includes summary stats", () => {
		const html = renderHtml();

		expect(html).toContain(">23</div>");
		expect(html).toContain("Total Stars");
		expect(html).toContain("Net change");
	});

	const TOTAL_LABELS: { locale: Locale; label: string }[] = [
		{ locale: "en", label: "Total Stars" },
		{ locale: "es", label: "Estrellas totales" },
		{ locale: "ca", label: "Estrelles totals" },
		{ locale: "it", label: "Stelle totali" },
	];

	it.each(TOTAL_LABELS)("labels the total as one phrase of the bundle in $locale", ({ locale, label }) => {
		const html = renderHtml({ config: { locale } });

		expect(html).toContain(`>${label}</div>`);
	});

	it("states the total's label for every locale the bundles ship", () => {
		expect(TOTAL_LABELS.map(({ locale }) => locale)).toEqual(LOCALES);
	});

	it("gives the repository table a trend column", () => {
		const html = renderHtml();

		expect(html).toContain(">Trend</th>");
		expect(html).toContain(trendIcon(1));
		expect(html).toContain(trendIcon(-1));
	});

	it("lists new repositories with their Star Count", () => {
		const results = makeComparisonResults();

		results.repos.push({
			name: "fresh",
			fullName: toRepositoryFullName("user/fresh"),
			owner: "user",
			current: 7,
			previous: null,
			delta: 0,
			isNew: true,
			isRemoved: false,
		});

		const html = renderHtml({ results });

		expect(html).toContain("New Repositories");
		expect(html).toContain('href="https://github.com/user/fresh"');
		expect(html).toContain("7 stars");
	});

	it("omits the new repositories section when nothing entered the tracked set", () => {
		expect(renderHtml()).not.toContain("New Repositories");
	});

	it("shows removed repos section when applicable", () => {
		const results = makeComparisonResults();

		results.repos.push({
			name: "gone",
			fullName: toRepositoryFullName("user/gone"),
			owner: "user",
			current: 0,
			previous: 3,
			delta: -3,
			isNew: false,
			isRemoved: true,
		});

		const html = renderHtml({ results });

		expect(html).toContain("Removed Repositories");
	});

	it("includes charts when history has multiple snapshots", () => {
		const history = makeMultiRepoHistory({ snapshots: [{ "user/repo-a": 20 }, { "user/repo-a": 23 }], stepDays: 1 });

		const html = renderHtml({ history, config: { includeCharts: true } });

		expect(html).toContain("Star Trend");
		expect(html).toContain("https://quickchart.io/chart");
	});

	it("includes comparison chart for top repositories", () => {
		const history = makeMultiRepoHistory({
			snapshots: [
				{ "user/repo-a": 10, "user/repo-b": 10 },
				{ "user/repo-a": 15, "user/repo-b": 10 },
			],
			stepDays: 1,
		});

		const html = renderHtml({ history, config: { includeCharts: true } });

		expect(html).toContain("By Repository");
		expect(html).toContain('alt="Stars per repository on 2026-01-02: repo-a with 15 stars, repo-b with 10 stars"');
	});

	it("includes individual repo charts section", () => {
		const history = makeMultiRepoHistory({
			snapshots: [
				{ "user/repo-a": 10, "user/repo-b": 10 },
				{ "user/repo-a": 15, "user/repo-b": 10 },
			],
			stepDays: 1,
		});

		const html = renderHtml({ history, config: { includeCharts: true } });

		expect(html).toContain("Individual Repository Charts");
		expect(html).toContain('alt="Star history of user/repo-a from 2026-01-01 to 2026-01-02: 10 to 15 stars"');
		expect(html).toContain('alt="Star history of user/repo-b from 2026-01-01 to 2026-01-02: 10 to 10 stars"');
		expect(html).not.toContain("<details>");
	});

	it("heads each individual repo chart with its Star Count and Delta", () => {
		const history = makeMultiRepoHistory({
			snapshots: [
				{ "user/repo-a": 10, "user/repo-b": 10 },
				{ "user/repo-a": 15, "user/repo-b": 8 },
			],
			stepDays: 1,
		});

		const html = renderHtml({ history, config: { includeCharts: true } });

		expect(html).toContain(`user/repo-a: 15 ★ (<span style="color:${COLORS.positive}`);
		expect(html).toContain("+5</span>)");
		expect(html).toContain(`user/repo-b: 8 ★ (<span style="color:${COLORS.negative}`);
		expect(html).toContain("-2</span>)");
	});

	it("applies chart-line-color to the star history, per-repo and forecast charts", () => {
		const history = makeMultiRepoHistory({
			snapshots: [
				{ "user/repo-a": 10, "user/repo-b": 10 },
				{ "user/repo-a": 15, "user/repo-b": 10 },
				{ "user/repo-a": 22, "user/repo-b": 12 },
			],
			stepDays: 1,
		});
		const forecastData: ForecastData = {
			aggregate: {
				forecasts: [
					{
						method: ForecastMethod.LINEAR_REGRESSION,
						points: [{ weekOffset: 1, predicted: 40 }],
					},
				],
			},
			repos: [],
		};

		const html = renderHtml({
			history,
			forecastData,
			config: { includeCharts: true, chartLineColor: "#6b63ff" },
		});
		const configs = [...html.matchAll(QUICKCHART_CONFIG)].map((match) => decodeURIComponent(match[1]));

		expect(configs.filter((config) => config.includes("#6b63ff")).length).toBeGreaterThanOrEqual(3);
		expect(configs[0]).not.toContain(COLORS.accent);
	});

	it("applies chart-line-width to the email chart data lines", () => {
		const history = makeMultiRepoHistory({ snapshots: [{ "user/repo-a": 20 }, { "user/repo-a": 23 }], stepDays: 1 });
		const configsOf = (html: string): string[] =>
			[...html.matchAll(QUICKCHART_CONFIG)].map((match) => decodeURIComponent(match[1]));

		const styled = configsOf(renderHtml({ history, config: { includeCharts: true, chartLineWidth: 5 } }));
		const plain = configsOf(renderHtml({ history, config: { includeCharts: true } }));

		expect(styled.every((config) => config.includes('"borderWidth":5'))).toBe(true);
		expect(plain.every((config) => config.includes(`"borderWidth":${DEFAULTS.chartLineWidth}`))).toBe(true);
	});

	it("includes stargazer section with avatars", () => {
		const stargazerDiff: StargazerDiffResult = {
			entries: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					newStargazers: [
						{
							login: "alice",
							avatarUrl: "https://avatars.githubusercontent.com/alice",
							profileUrl: "https://github.com/alice",
							starredAt: "2026-01-15T10:00:00Z",
						},
					],
				},
			],
			totalNew: 1,
		};

		const html = renderHtml({ stargazerDiff });

		expect(html).toContain("New Stargazers");
		expect(html).toContain("alice");
		expect(html).toContain('width="32" height="32"');
		expect(html).toContain("border-radius:50%");
		expect(html).toContain("2026-01-15");
	});

	it("marks each stargazer avatar as decorative, since the login is printed beside it", () => {
		const stargazerDiff: StargazerDiffResult = {
			entries: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					newStargazers: [
						{
							login: "alice",
							avatarUrl: "https://avatars.githubusercontent.com/alice",
							profileUrl: "https://github.com/alice",
							starredAt: "2026-01-15T10:00:00Z",
						},
						{
							login: "bob",
							avatarUrl: "https://avatars.githubusercontent.com/bob",
							profileUrl: "https://github.com/bob",
							starredAt: "2026-01-16T10:00:00Z",
						},
					],
				},
			],
			totalNew: 2,
		};

		const avatars = [...renderHtml({ stargazerDiff }).matchAll(IMG_TAG)]
			.map(([img]) => img)
			.filter((img) => {
				const src = img.match(IMG_SRC)?.[1];

				return src !== undefined && new URL(src).hostname === AVATAR_HOST;
			});

		expect(avatars).toHaveLength(2);
		expect(avatars.every((avatar) => avatar.includes(' alt="" '))).toBe(true);
	});

	it("shows no-new-stargazers message when diff is empty", () => {
		const stargazerDiff: StargazerDiffResult = {
			entries: [],
			totalNew: 0,
		};

		const html = renderHtml({ stargazerDiff });

		expect(html).toContain("New Stargazers");
		expect(html).toContain("No new stargazers since last run");
	});

	it("renders the sampled note alongside new stargazers", () => {
		const stargazerDiff: StargazerDiffResult = {
			entries: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					newStargazers: [
						{
							login: "alice",
							avatarUrl: "https://avatars.githubusercontent.com/alice",
							profileUrl: "https://github.com/alice",
							starredAt: "2026-01-15T10:00:00Z",
						},
					],
				},
			],
			totalNew: 1,
			sampledRepos: [toRepositoryFullName("user/huge")],
		};

		const html = renderHtml({ stargazerDiff });

		expect(html).toContain("sampled repositories: user/huge");
	});

	it("renders the sampled note when all repos are sampled (no new stargazers)", () => {
		const stargazerDiff: StargazerDiffResult = {
			entries: [],
			totalNew: 0,
			sampledRepos: [toRepositoryFullName("user/huge"), toRepositoryFullName("user/big")],
		};

		const html = renderHtml({ stargazerDiff });

		expect(html).toContain("New Stargazers");
		expect(html).toContain("sampled repositories: user/huge, user/big");
	});

	it("includes forecast section with tables", () => {
		const forecastData: ForecastData = {
			aggregate: {
				forecasts: [
					{
						method: ForecastMethod.LINEAR_REGRESSION,
						points: [
							{ weekOffset: 1, predicted: 25 },
							{ weekOffset: 2, predicted: 27 },
							{ weekOffset: 3, predicted: 29 },
							{ weekOffset: 4, predicted: 31 },
						],
					},
					{
						method: ForecastMethod.WEIGHTED_MOVING_AVERAGE,
						points: [
							{ weekOffset: 1, predicted: 24 },
							{ weekOffset: 2, predicted: 25 },
							{ weekOffset: 3, predicted: 26 },
							{ weekOffset: 4, predicted: 27 },
						],
					},
				],
			},
			repos: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					source: ForecastSource.OWN,
					forecasts: [
						{
							method: ForecastMethod.LINEAR_REGRESSION,
							points: [
								{ weekOffset: 1, predicted: 17 },
								{ weekOffset: 2, predicted: 19 },
								{ weekOffset: 3, predicted: 21 },
								{ weekOffset: 4, predicted: 23 },
							],
						},
						{
							method: ForecastMethod.WEIGHTED_MOVING_AVERAGE,
							points: [
								{ weekOffset: 1, predicted: 16 },
								{ weekOffset: 2, predicted: 17 },
								{ weekOffset: 3, predicted: 18 },
								{ weekOffset: 4, predicted: 19 },
							],
						},
					],
				},
			],
		};

		const html = renderHtml({ forecastData });

		expect(html).toContain("Growth Forecast");
		expect(html).toContain("Linear Regression");
		expect(html).toContain("Weighted Moving Average");
		expect(html).toContain("Week 1");
		expect(html).toContain('font-size:12px;">25</td>');
		expect(html).toContain("By Repository");
		expect(html).toContain("user/repo-a");
		expect(html).not.toContain("<details>");
	});

	it("uses neutral color for zero delta", () => {
		const html = renderHtml({
			results: makeComparisonResults({
				repos: [
					{
						name: "repo-a",
						fullName: toRepositoryFullName("user/repo-a"),
						owner: "user",
						current: 10,
						previous: 10,
						delta: 0,
						isNew: false,
						isRemoved: false,
					},
				],
				summary: {
					totalStars: 10,
					totalPrevious: 10,
					totalDelta: 0,
					newStars: 0,
					lostStars: 0,
					changed: false,
				},
			}),
		});

		expect(html).toMatch(deltaCell({ color: COLORS.neutral, delta: "0" }));
	});

	it("embeds a per-repo forecast chart only when the run drew one", () => {
		const history = makeMultiRepoHistory({
			snapshots: [
				{ "user/repo-a": 10, "user/repo-b": 10 },
				{ "user/repo-a": 15, "user/repo-b": 10 },
			],
			stepDays: 1,
		});
		const forecastData: ForecastData = {
			aggregate: {
				forecasts: [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 25 }] }],
			},
			repos: [
				{
					repoFullName: toRepositoryFullName("user/repo-a"),
					source: ForecastSource.OWN,
					forecasts: [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 17 }] }],
				},
			],
		};

		const drawn = renderHtml({ history, forecastData, config: { includeCharts: true } });
		const undrawn = renderHtml({
			history,
			forecastData,
			config: { includeCharts: true },
			drawn: new Set(),
		});
		const titlesIn = (html: string): string[] =>
			[...html.matchAll(QUICKCHART_CONFIG)].map((match) => decodeURIComponent(match[1]));

		expect(titlesIn(drawn).some((config) => config.includes("user/repo-a Growth Forecast"))).toBe(true);
		expect(titlesIn(undrawn).some((config) => config.includes("user/repo-a Growth Forecast"))).toBe(false);
		expect(undrawn).toContain("By Repository");
	});

	it("includes explicit background-color on body", () => {
		const html = renderHtml();

		expect(html).toContain(`background-color:${COLORS.white}`);
	});

	it("escapes every GitHub-sourced string it prints", () => {
		const fullName = toRepositoryFullName("user/repo<b>");
		const forecasts = [{ method: ForecastMethod.LINEAR_REGRESSION, points: [{ weekOffset: 1, predicted: 20 }] }];

		const html = renderHtml({
			results: makeComparisonResults({
				repos: [
					makeRepoResult({ name: "repo<b>", overrides: { current: 15, previous: 10, delta: 5 } }),
					makeRepoResult({ name: "gone<b>", overrides: { current: 0, previous: 3, delta: -3, isRemoved: true } }),
				],
			}),
			history: makeMultiRepoHistory({ snapshots: [{ [fullName]: 10 }, { [fullName]: 15 }], stepDays: 1 }),
			stargazerDiff: {
				entries: [
					{
						repoFullName: fullName,
						newStargazers: [{ login: "<b>", avatarUrl: "<b>", profileUrl: "<b>", starredAt: "<b>" }],
					},
				],
				totalNew: 1,
				sampledRepos: [fullName],
			},
			forecastData: {
				aggregate: { forecasts },
				repos: [{ repoFullName: fullName, source: ForecastSource.OWN, forecasts }],
			},
			config: { includeCharts: true },
		});

		expect(html).toContain("user/repo&lt;b&gt;");
		expect(html).toContain('alt="Star history of user/repo&lt;b&gt; from 2026-01-01 to 2026-01-02: 10 to 15 stars"');
		expect(html).not.toContain("<b>");
	});
});
