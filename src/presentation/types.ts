import type { RepositoryFullName } from "@domain/brands";
import type { ForecastResult } from "@domain/forecast";
import type { History } from "@domain/types";

export interface ColorPalette {
	accent: string;
	positive: string;
	negative: string;
	neutral: string;
	link: string;
	text: string;
	white: string;
	shadow: string;
	muted: string;
	tableHeaderBg: string;
	tableHeaderBorder: string;
	cellBorder: string;
	gradientStart: string;
}

export interface ChartHistories {
	aggregate: History;
	forRepo: (repoFullName: RepositoryFullName) => History;
	reconstructedForRepo: (repoFullName: RepositoryFullName) => History | null;
}

export interface TopRepo {
	fullName: RepositoryFullName;
	current: number;
	delta: number;
}

export interface PerRepoChart extends TopRepo {
	history: History;
}

export interface PerRepoForecast {
	repoFullName: RepositoryFullName;
	forecasts: ForecastResult[];
	chartHistory: History | null;
}
