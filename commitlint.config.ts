import type { UserConfig } from "@commitlint/types";

const RELEASE_COMMIT = /^chore\([a-z0-9-]+\): release \d+\.\d+\.\d+ \[skip ci\]/;

const AI_ATTRIBUTION =
	/^(co-authored-by:.*\b(claude|anthropic)\b|claude-session:)|generated with \[claude code\]|claude\.ai\/code\/session_/im;

const configuration: UserConfig = {
	extends: ["@commitlint/config-conventional"],
	formatter: "@commitlint/format",
	ignores: [(commit) => RELEASE_COMMIT.test(commit)],
	plugins: [
		{
			rules: {
				"no-ai-attribution": ({ raw }) => [
					!AI_ATTRIBUTION.test(raw ?? ""),
					"credit no AI assistant: drop the Co-Authored-By, Claude-Session and Generated with Claude Code lines",
				],
			},
		},
	],
	rules: {
		"no-ai-attribution": [2, "always"],
		"scope-case": [2, "always", ["lower-case", "pascal-case", "camel-case"]],
		"header-max-length": [2, "always", 130],
	},
};

export default configuration;
