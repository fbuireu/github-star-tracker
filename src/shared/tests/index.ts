import { DEFAULTS } from "@config/defaults";
import type { Config } from "@config/types";
import { toRepositoryFullName } from "@domain/brands";
import type { Stargazer, StargazerMap } from "@domain/stargazers";
import type { ComparisonResults, History, RepoInfo, RepoResult, Snapshot } from "@domain/types";

const MS_PER_DAY = 86_400_000;
const DEFAULT_SERIES_START = Date.UTC(2026, 0, 1);
const DEFAULT_HISTORY_STEP_DAYS = 7;

export function makeConfig(overrides: Partial<Config> = {}): Config {
	return { ...DEFAULTS, ...overrides };
}

interface MakeRepoInfoParams {
	name: string;
	stars?: number;
	overrides?: Partial<RepoInfo>;
}

export function makeRepoInfo({ name, stars = 10, overrides = {} }: MakeRepoInfoParams): RepoInfo {
	return {
		owner: "user",
		name,
		fullName: toRepositoryFullName(`user/${name}`),
		private: false,
		archived: false,
		fork: false,
		stars,
		...overrides,
	};
}

interface MakeStargazerParams {
	starredAt: string;
	login?: string;
}

export function makeStargazer({ starredAt, login = `u-${starredAt}` }: MakeStargazerParams): Stargazer {
	return { login, avatarUrl: "", profileUrl: "", starredAt };
}

export function makeStargazerMap(loginsByRepo: Record<string, string[]>): StargazerMap {
	return Object.fromEntries(
		Object.entries(loginsByRepo).map(([fullName, logins]) => [toRepositoryFullName(fullName), logins]),
	);
}

interface MakeStargazerSeriesParams {
	count: number;
	startMs?: number;
	stepDays?: number;
}

export function makeStargazerSeries({
	count,
	startMs = DEFAULT_SERIES_START,
	stepDays = 1,
}: MakeStargazerSeriesParams): Stargazer[] {
	return Array.from({ length: count }, (_, index) =>
		makeStargazer({
			login: `u${index}`,
			starredAt: new Date(startMs + index * stepDays * MS_PER_DAY).toISOString(),
		}),
	);
}

interface MakeSnapshotParams {
	timestamp: string;
	totalStars: number;
}

export function makeSnapshot({ timestamp, totalStars }: MakeSnapshotParams): Snapshot {
	return { timestamp, totalStars, repos: [] };
}

interface MakeHistoryParams {
	starCounts: number[];
	stepDays?: number;
}

export function makeHistory({ starCounts, stepDays = DEFAULT_HISTORY_STEP_DAYS }: MakeHistoryParams): History {
	return {
		snapshots: starCounts.map((totalStars, index) =>
			makeSnapshot({
				timestamp: new Date(DEFAULT_SERIES_START + index * stepDays * MS_PER_DAY).toISOString(),
				totalStars,
			}),
		),
	};
}

interface MakeMultiRepoSnapshotParams {
	timestamp: string;
	repoStars: Record<string, number>;
}

function makeMultiRepoSnapshot({ timestamp, repoStars }: MakeMultiRepoSnapshotParams): Snapshot {
	const repos = Object.entries(repoStars).map(([fullName, stars]) => ({
		fullName: toRepositoryFullName(fullName),
		name: fullName.split("/")[1],
		owner: fullName.split("/")[0],
		stars,
	}));

	return {
		timestamp,
		totalStars: repos.reduce((sum, repo) => sum + repo.stars, 0),
		repos,
	};
}

interface MakeMultiRepoHistoryParams {
	snapshots: Record<string, number>[];
	stepDays?: number;
}

export function makeMultiRepoHistory({
	snapshots,
	stepDays = DEFAULT_HISTORY_STEP_DAYS,
}: MakeMultiRepoHistoryParams): History {
	return {
		snapshots: snapshots.map((repoStars, index) =>
			makeMultiRepoSnapshot({
				timestamp: new Date(DEFAULT_SERIES_START + index * stepDays * MS_PER_DAY).toISOString(),
				repoStars,
			}),
		),
	};
}

interface MakeRepoResultParams {
	name: string;
	overrides?: Partial<RepoResult>;
}

export function makeRepoResult({ name, overrides = {} }: MakeRepoResultParams): RepoResult {
	return {
		name,
		fullName: toRepositoryFullName(`user/${name}`),
		owner: "user",
		current: 10,
		previous: 10,
		delta: 0,
		isNew: false,
		isRemoved: false,
		...overrides,
	};
}

export function makeComparisonResults(overrides: Partial<ComparisonResults> = {}): ComparisonResults {
	return {
		repos: [
			makeRepoResult({ name: "repo-a", overrides: { current: 15, previous: 10, delta: 5 } }),
			makeRepoResult({ name: "repo-b", overrides: { current: 8, previous: 10, delta: -2 } }),
		],
		summary: {
			totalStars: 23,
			totalPrevious: 20,
			totalDelta: 3,
			newStars: 5,
			lostStars: 2,
			changed: true,
		},
		...overrides,
	};
}
