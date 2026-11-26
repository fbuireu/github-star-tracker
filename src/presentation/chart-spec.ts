import { ChartRange } from "@config/types";
import type { RepositoryFullName } from "@domain/brands";
import { DAYS_PER_WEEK, MS_PER_DAY, STAR_MILESTONES } from "@domain/constants";
import { type ForecastData, ForecastMethod, type ForecastResult } from "@domain/forecast";
import { buildAxisLabels, formatCount, formatDate, isoDate } from "@domain/formatting";
import { repoStarSeries } from "@domain/snapshot";
import { toEpochMs } from "@domain/time";
import type { History, Snapshot } from "@domain/types";
import { getTranslations, interpolate, type Locale } from "@i18n";
import { CHART, CHART_COMPARISON_COLORS, LIGHT_PALETTE, MIN_SNAPSHOTS_FOR_CHART, TREND_WINDOW } from "./constants";
import { forecastMethodLabel } from "./shared";
import type { ColorPalette } from "./types";

export function isPlottable(history: History): boolean {
	return history.snapshots.length >= MIN_SNAPSHOTS_FOR_CHART;
}

const CHART_RANGE_DAYS: Record<ChartRange, number> = {
	[ChartRange.D30]: 30,
	[ChartRange.D90]: 90,
	[ChartRange.Y1]: 365,
	[ChartRange.ALL]: Number.POSITIVE_INFINITY,
};

interface FilterSnapshotsByRangeParams<T> {
	snapshots: T[];
	range: ChartRange;
}

function filterSnapshotsByRange<T extends { timestamp: string }>({
	snapshots,
	range,
}: FilterSnapshotsByRangeParams<T>): T[] {
	const days = CHART_RANGE_DAYS[range];
	const last = snapshots.at(-1);
	if (!Number.isFinite(days) || last === undefined) return snapshots;

	const lastTimestamp = toEpochMs(last.timestamp);
	if (lastTimestamp === null) return snapshots;

	const cutoff = lastTimestamp - days * MS_PER_DAY;

	return snapshots.filter((snapshot) => {
		const timestamp = toEpochMs(snapshot.timestamp);

		return timestamp !== null && timestamp >= cutoff;
	});
}

interface SelectChartSnapshotsParams<T> {
	snapshots: T[];
	range: ChartRange;
	maxPoints?: number;
}

function selectChartSnapshots<T extends { timestamp: string }>({
	snapshots,
	range,
	maxPoints,
}: SelectChartSnapshotsParams<T>): T[] {
	const windowed = filterSnapshotsByRange({ snapshots, range });
	const limit = maxPoints ?? CHART.maxDataPoints;

	if (limit <= 0 || windowed.length <= limit) return [...windowed];
	if (limit === 1) return windowed.slice(-1);

	const step = (windowed.length - 1) / (limit - 1);

	return Array.from({ length: limit }, (_, index) => windowed[Math.round(index * step)]);
}

interface MovingAverageSeriesParams {
	values: number[];
	window: number;
}

function movingAverageSeries({ values, window }: MovingAverageSeriesParams): number[] {
	return values.map((_, index) => {
		const slice = values.slice(Math.max(0, index - window + 1), index + 1);
		const sum = slice.reduce((total, value) => total + value, 0);

		return Math.round(sum / slice.length);
	});
}

interface ForecastChartSeries {
	historical: (number | null)[];
	linearRegression: (number | null)[];
	weightedMovingAverage: (number | null)[];
}

interface BuildForecastChartSeriesParams {
	historicalData: number[];
	forecasts: ForecastResult[];
}

function buildForecastChartSeries({ historicalData, forecasts }: BuildForecastChartSeriesParams): ForecastChartSeries {
	const forecastLength = forecasts[0]?.points.length ?? 0;
	const findPoints = (method: string): { predicted: number }[] | undefined =>
		forecasts.find((forecast) => forecast.method === method)?.points;
	const lastHistorical = historicalData.at(-1) ?? 0;
	const padLength = historicalData.length;
	const projectFromLast = (points: { predicted: number }[] | undefined): (number | null)[] => [
		...new Array(padLength - 1).fill(null),
		lastHistorical,
		...(points?.map((point) => point.predicted) ?? []),
	];

	return {
		historical: [...historicalData, ...new Array(forecastLength).fill(null)],
		linearRegression: projectFromLast(findPoints(ForecastMethod.LINEAR_REGRESSION)),
		weightedMovingAverage: projectFromLast(findPoints(ForecastMethod.WEIGHTED_MOVING_AVERAGE)),
	};
}

export const AxisLabels = {
	THINNED: "thinned",
	DATES: "dates",
} as const;

export type AxisLabels = (typeof AxisLabels)[keyof typeof AxisLabels];

export const SeriesDash = {
	NONE: "none",
	TREND: "trend",
	LINEAR_REGRESSION: "linear-regression",
	WEIGHTED_MOVING_AVERAGE: "weighted-moving-average",
	DOTTED: "dotted",
	LONG_DASH: "long-dash",
	DASH_DOT: "dash-dot",
	LONG_DASH_DOT: "long-dash-dot",
	SHORT_DASH: "short-dash",
	FINE_DOTS: "fine-dots",
	DASH_DOT_DOT: "dash-dot-dot",
	EXTRA_LONG_DASH: "extra-long-dash",
	SPARSE_DOTS: "sparse-dots",
} as const;

export type SeriesDash = (typeof SeriesDash)[keyof typeof SeriesDash];

export const SeriesWeight = {
	PRIMARY: "primary",
	SECONDARY: "secondary",
	HIDDEN: "hidden",
} as const;

export type SeriesWeight = (typeof SeriesWeight)[keyof typeof SeriesWeight];

const COMPARISON_DASHES: readonly SeriesDash[] = [
	SeriesDash.NONE,
	SeriesDash.DOTTED,
	SeriesDash.LONG_DASH,
	SeriesDash.DASH_DOT,
	SeriesDash.LONG_DASH_DOT,
	SeriesDash.SHORT_DASH,
	SeriesDash.FINE_DOTS,
	SeriesDash.DASH_DOT_DOT,
	SeriesDash.EXTRA_LONG_DASH,
	SeriesDash.SPARSE_DOTS,
];

export interface ChartSeries {
	label: string;
	data: (number | null)[];
	color: string;
	fill: boolean;
	dash: SeriesDash;
	weight: SeriesWeight;
}

export interface ChartMilestone {
	value: number;
	label: string;
}

export interface ChartSpec {
	labels: string[];
	series: ChartSeries[];
	title: string;
	description: string;
	showLegend: boolean;
	milestones: readonly ChartMilestone[];
}

interface SelectWindowParams {
	history: History;
	locale: Locale;
	range: ChartRange;
	maxPoints?: number;
	axisLabels: AxisLabels;
}

interface Window {
	snapshots: Snapshot[];
	labels: string[];
}

function selectWindow({ history, locale, range, maxPoints, axisLabels }: SelectWindowParams): Window {
	const snapshots = selectChartSnapshots({ snapshots: history.snapshots, range, maxPoints });
	const timestamps = snapshots.map((snapshot) => snapshot.timestamp);

	return {
		snapshots,
		labels:
			axisLabels === AxisLabels.THINNED
				? buildAxisLabels({ timestamps, locale })
				: timestamps.map((timestamp) => formatDate({ timestamp, locale })),
	};
}

interface SnapshotSpan {
	start: string;
	end: string;
}

function snapshotSpan(snapshots: Snapshot[]): SnapshotSpan {
	return {
		start: isoDate(snapshots.at(0)?.timestamp ?? ""),
		end: isoDate(snapshots.at(-1)?.timestamp ?? ""),
	};
}

function lastValue(data: (number | null)[]): number {
	return data.findLast((value): value is number => value !== null) ?? 0;
}

interface DescribeStarRangeParams {
	template: string;
	name: string;
	snapshots: Snapshot[];
	data: (number | null)[];
}

function describeStarRange({ template, name, snapshots, data }: DescribeStarRangeParams): string {
	return interpolate({
		template,
		params: { ...snapshotSpan(snapshots), name, from: data.at(0) ?? 0, to: lastValue(data) },
	});
}

interface ProjectedDateParams {
	timestamp: string;
	weeks: number;
}

function projectedDate({ timestamp, weeks }: ProjectedDateParams): string {
	const epochMs = toEpochMs(timestamp);

	if (epochMs === null) return isoDate(timestamp);

	return isoDate(new Date(epochMs + weeks * DAYS_PER_WEEK * MS_PER_DAY).toISOString());
}

function resolveMilestones(customMilestones: readonly number[]): readonly number[] {
	return customMilestones.length > 0 ? customMilestones : STAR_MILESTONES;
}

interface VisibleMilestonesParams {
	series: ChartSeries[];
	milestones: readonly number[];
	locale: Locale;
}

function visibleMilestones({ series, milestones, locale }: VisibleMilestonesParams): readonly ChartMilestone[] {
	const values = series.flatMap((entry) => entry.data.filter((value): value is number => value !== null));

	if (values.length === 0) return [];

	const min = Math.min(...values);
	const max = Math.max(...values);

	return milestones
		.filter((milestone) => milestone > min && milestone < max)
		.map((value) => ({ value, label: `${formatCount({ count: value, locale })} ★` }));
}

interface StarHistorySpecParams extends SelectWindowParams {
	title: string;
	palette: ColorPalette;
	lineColor?: string;
	milestones: boolean;
	customMilestones: readonly number[];
	trendLine: boolean;
}

function starHistorySpec({
	title,
	palette,
	lineColor,
	milestones,
	customMilestones,
	trendLine,
	...window
}: StarHistorySpecParams): ChartSpec {
	const t = getTranslations(window.locale);
	const { snapshots, labels } = selectWindow(window);
	const data = snapshots.map((snapshot) => snapshot.totalStars);
	const series: ChartSeries[] = [
		{
			label: t.report.stars,
			data,
			color: lineColor ?? palette.accent,
			fill: true,
			dash: SeriesDash.NONE,
			weight: SeriesWeight.PRIMARY,
		},
	];

	if (trendLine) {
		series.push({
			label: t.report.trendLine,
			data: movingAverageSeries({ values: data, window: TREND_WINDOW }),
			color: palette.neutral,
			fill: false,
			dash: SeriesDash.TREND,
			weight: SeriesWeight.HIDDEN,
		});
	}

	return {
		labels,
		series,
		title,
		description: describeStarRange({
			template: t.chartAlt.starHistory,
			name: "",
			snapshots,
			data,
		}),
		showLegend: false,
		milestones: milestones
			? visibleMilestones({
					series,
					milestones: resolveMilestones(customMilestones),
					locale: window.locale,
				})
			: [],
	};
}

interface PerRepoSpecParams extends SelectWindowParams {
	repoFullName: RepositoryFullName;
	title: string;
	palette: ColorPalette;
	lineColor?: string;
}

function perRepoSpec({ repoFullName, title, palette, lineColor, ...window }: PerRepoSpecParams): ChartSpec {
	const t = getTranslations(window.locale);
	const { snapshots, labels } = selectWindow(window);
	const data = repoStarSeries({ snapshots, repoFullName });

	return {
		labels,
		series: [
			{
				label: t.report.stars,
				data,
				color: lineColor ?? palette.accent,
				fill: true,
				dash: SeriesDash.NONE,
				weight: SeriesWeight.PRIMARY,
			},
		],
		title,
		description: describeStarRange({ template: t.chartAlt.repoStarHistory, name: repoFullName, snapshots, data }),
		showLegend: false,
		milestones: [],
	};
}

interface ComparisonSpecParams extends SelectWindowParams {
	repoNames: RepositoryFullName[];
	title: string;
}

function comparisonSpec({ repoNames, title, ...window }: ComparisonSpecParams): ChartSpec | null {
	if (repoNames.length === 0) return null;

	const t = getTranslations(window.locale);
	const { snapshots, labels } = selectWindow(window);
	const capped = repoNames.slice(0, CHART.maxComparison);
	const owners = new Set(capped.map((name) => name.split("/")[0]));
	const useShortLabels = owners.size === 1;
	const series: ChartSeries[] = capped.map((repoName, index) => ({
		label: useShortLabels ? repoName.split("/")[1] : repoName,
		data: repoStarSeries({ snapshots, repoFullName: repoName }),
		color: CHART_COMPARISON_COLORS[index % CHART_COMPARISON_COLORS.length],
		fill: false,
		dash: COMPARISON_DASHES[index % COMPARISON_DASHES.length],
		weight: SeriesWeight.SECONDARY,
	}));

	return {
		labels,
		series,
		title,
		description: interpolate({
			template: t.chartAlt.comparison,
			params: {
				date: snapshotSpan(snapshots).end,
				repos: series
					.map((entry) =>
						interpolate({
							template: t.chartAlt.comparisonItem,
							params: { name: entry.label, count: lastValue(entry.data) },
						}),
					)
					.join(", "),
			},
		}),
		showLegend: true,
		milestones: [],
	};
}

interface ForecastChartSpecParams extends Omit<SelectWindowParams, "axisLabels"> {
	forecasts: ForecastResult[];
	observed: (snapshots: Snapshot[]) => number[];
	title: string;
	repoFullName: RepositoryFullName | null;
	palette: ColorPalette;
	lineColor?: string;
}

interface ForecastSpecParams extends Omit<ForecastChartSpecParams, "forecasts" | "observed" | "repoFullName"> {
	forecastData: ForecastData;
}

interface PerRepoForecastSpecParams extends ForecastSpecParams {
	repoFullName: RepositoryFullName;
}

function forecastSpec({ forecastData, ...rest }: ForecastSpecParams): ChartSpec | null {
	return forecastChartSpec({
		...rest,
		repoFullName: null,
		forecasts: forecastData.aggregate.forecasts,
		observed: (snapshots) => snapshots.map((snapshot) => snapshot.totalStars),
	});
}

function perRepoForecastSpec({ forecastData, repoFullName, ...rest }: PerRepoForecastSpecParams): ChartSpec | null {
	return forecastChartSpec({
		...rest,
		repoFullName,
		forecasts: forecastData.repos.find((repo) => repo.repoFullName === repoFullName)?.forecasts ?? [],
		observed: (snapshots) => repoStarSeries({ snapshots, repoFullName }),
	});
}

function forecastChartSpec({
	forecasts,
	observed,
	title,
	repoFullName,
	palette,
	lineColor,
	...window
}: ForecastChartSpecParams): ChartSpec | null {
	if (forecasts.length === 0) return null;

	const t = getTranslations(window.locale);
	const { snapshots, labels: historicalLabels } = selectWindow({
		...window,
		axisLabels: AxisLabels.DATES,
	});
	const historicalData = observed(snapshots);
	const forecastLabels = (forecasts[0]?.points ?? []).map((point) =>
		interpolate({ template: t.forecast.week, params: { n: point.weekOffset } }),
	);
	const series = buildForecastChartSeries({ historicalData, forecasts });
	const lastTimestamp = snapshots.at(-1)?.timestamp ?? "";
	const projections = forecasts
		.flatMap((forecast) => {
			const last = forecast.points.at(-1);

			return last === undefined
				? []
				: [
						interpolate({
							template: t.chartAlt.forecastItem,
							params: { count: last.predicted, method: forecastMethodLabel({ method: forecast.method, t }) },
						}),
					];
		})
		.join(", ");
	const horizonWeeks = Math.max(
		0,
		...forecasts.flatMap((forecast) => forecast.points.map((point) => point.weekOffset)),
	);

	return {
		labels: [...historicalLabels, ...forecastLabels],
		series: [
			{
				label: t.report.starHistory,
				data: series.historical,
				color: lineColor ?? palette.accent,
				fill: true,
				dash: SeriesDash.NONE,
				weight: SeriesWeight.PRIMARY,
			},
			{
				label: t.forecast.linearRegression,
				data: series.linearRegression,
				color: palette.positive,
				fill: false,
				dash: SeriesDash.LINEAR_REGRESSION,
				weight: SeriesWeight.SECONDARY,
			},
			{
				label: t.forecast.weightedMovingAverage,
				data: series.weightedMovingAverage,
				color: palette.negative,
				fill: false,
				dash: SeriesDash.WEIGHTED_MOVING_AVERAGE,
				weight: SeriesWeight.SECONDARY,
			},
		],
		title,
		description: interpolate({
			template: repoFullName === null ? t.chartAlt.forecast : t.chartAlt.repoForecast,
			params: {
				name: repoFullName ?? "",
				start: isoDate(lastTimestamp),
				end: projectedDate({ timestamp: lastTimestamp, weeks: horizonWeeks }),
				current: historicalData.at(-1) ?? 0,
				projections,
			},
		}),
		showLegend: true,
		milestones: [],
	};
}

export const ChartKind = {
	STAR_HISTORY: "star-history",
	PER_REPO: "per-repo",
	COMPARISON: "comparison",
	FORECAST: "forecast",
	PER_REPO_FORECAST: "per-repo-forecast",
} as const;

export type ChartKind = (typeof ChartKind)[keyof typeof ChartKind];

interface ChartRequestBase {
	history: History;
}

interface StarHistoryChartRequest extends ChartRequestBase {
	kind: typeof ChartKind.STAR_HISTORY;
	lineColor?: string;
	milestones: boolean;
	customMilestones: readonly number[];
	trendLine: boolean;
}

interface PerRepoChartRequest extends ChartRequestBase {
	kind: typeof ChartKind.PER_REPO;
	repoFullName: RepositoryFullName;
	lineColor?: string;
}

interface ComparisonChartRequest extends ChartRequestBase {
	kind: typeof ChartKind.COMPARISON;
	repoNames: RepositoryFullName[];
}

interface ForecastChartRequest extends ChartRequestBase {
	kind: typeof ChartKind.FORECAST;
	forecastData: ForecastData;
	lineColor?: string;
}

interface PerRepoForecastChartRequest extends ChartRequestBase {
	kind: typeof ChartKind.PER_REPO_FORECAST;
	forecastData: ForecastData;
	repoFullName: RepositoryFullName;
	lineColor?: string;
}

export type ChartRequest =
	| StarHistoryChartRequest
	| PerRepoChartRequest
	| ComparisonChartRequest
	| ForecastChartRequest
	| PerRepoForecastChartRequest;

interface BuildChartSpecParams {
	request: ChartRequest;
	locale: Locale;
	palette: ColorPalette;
	axisLabels: AxisLabels;
	range: ChartRange;
	maxPoints?: number;
}

export function buildChartSpec({
	request,
	locale,
	palette,
	axisLabels,
	range,
	maxPoints,
}: BuildChartSpecParams): ChartSpec | null {
	if (!isPlottable(request.history)) return null;

	const t = getTranslations(locale);
	const window = { history: request.history, locale, range, maxPoints, axisLabels };

	switch (request.kind) {
		case ChartKind.STAR_HISTORY:
			return starHistorySpec({
				...window,
				title: t.report.starHistory,
				palette,
				lineColor: request.lineColor,
				milestones: request.milestones,
				customMilestones: request.customMilestones,
				trendLine: request.trendLine,
			});
		case ChartKind.PER_REPO:
			return perRepoSpec({
				...window,
				repoFullName: request.repoFullName,
				title: interpolate({ template: t.report.repoChartTitle, params: { name: request.repoFullName } }),
				palette,
				lineColor: request.lineColor,
			});
		case ChartKind.COMPARISON:
			return comparisonSpec({
				...window,
				repoNames: request.repoNames,
				title: t.report.topRepositories,
			});
		case ChartKind.FORECAST:
			return forecastSpec({
				...window,
				forecastData: request.forecastData,
				title: t.forecast.sectionTitle,
				palette,
				lineColor: request.lineColor,
			});
		case ChartKind.PER_REPO_FORECAST:
			return perRepoForecastSpec({
				...window,
				forecastData: request.forecastData,
				repoFullName: request.repoFullName,
				title: interpolate({ template: t.forecast.repoChartTitle, params: { name: request.repoFullName } }),
				palette,
				lineColor: request.lineColor,
			});
	}
}

interface DescribeChartParams {
	request: ChartRequest;
	locale: Locale;
	range: ChartRange;
	fallback: string;
}

export function describeChart({ request, locale, range, fallback }: DescribeChartParams): string {
	const spec = buildChartSpec({
		request,
		locale,
		palette: LIGHT_PALETTE,
		axisLabels: AxisLabels.DATES,
		range,
	});

	return spec === null ? fallback : spec.description;
}
