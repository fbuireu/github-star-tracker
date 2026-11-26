import * as fs from "node:fs";
import * as path from "node:path";
import * as core from "@actions/core";
import { toDataBranchName } from "@domain/brands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { execute } from "./commands";
import { cleanup, initializeDataBranch } from "./worktree";

vi.mock("node:fs");
vi.mock("./commands", async (importOriginal) => ({
	...(await importOriginal<typeof import("./commands")>()),
	execute: vi.fn(),
}));
vi.mock("@actions/core", () => ({
	info: vi.fn(),
	debug: vi.fn(),
	setSecret: vi.fn(),
}));

const BRANCH = toDataBranchName("star-tracker-data");
const DATA_DIR = `.${BRANCH}`;
const TOKEN = "secret-token";
const CREDENTIAL = Buffer.from(`x-access-token:${TOKEN}`).toString("base64");
const AUTH_ARGS = ["-c", `http.extraheader=AUTHORIZATION: basic ${CREDENTIAL}`];
const OPTIONS = { dataBranch: BRANCH, readOnly: false, token: TOKEN };
const CHECKOUT_INSTRUCTION =
	'This action must run inside a checked-out repository. Add an "actions/checkout" step before this action in your workflow.';
const NOT_A_REPOSITORY = "fatal: not a git repository (or any of the parent directories): .git";
const DUBIOUS_OWNERSHIP = "fatal: detected dubious ownership in repository at '/github/workspace'";
const GIT_REPOSITORY_PROBE_FAILURE = (detail: string): string =>
	`Git command failed: "git rev-parse --is-inside-work-tree"\n${detail}`;
const isRepositoryProbe = (args: string[]): boolean => args.includes("rev-parse");

function ranGit(...args: string[]): boolean {
	return vi.mocked(execute).mock.calls.some(([params]) => JSON.stringify(params.args) === JSON.stringify(args));
}

interface FailGitWhenParams {
	matches: (args: string[]) => boolean;
	error?: Error;
}

function failGitWhen({ matches, error = new Error("git failed") }: FailGitWhenParams): void {
	vi.mocked(execute).mockImplementation(({ args }) => {
		if (matches(args)) throw error;

		return "";
	});
}

const isRemoteProbe = (args: string[]): boolean => args.includes("ls-remote");

function remoteHasBranch(): void {
	vi.mocked(execute).mockImplementation(({ args }) => (isRemoteProbe(args) ? `abc123	refs/heads/${BRANCH}` : ""));
}
const isWorktreeRemove = (args: string[]): boolean => args.includes("worktree") && args.includes("remove");

describe("initializeDataBranch", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(execute).mockReturnValue("");
		vi.mocked(fs.existsSync).mockReturnValue(false);
	});

	it("derives the data directory from the branch name", () => {
		expect(initializeDataBranch(OPTIONS)).toBe(DATA_DIR);
	});

	it("guards the repository and sets the bot identity before touching the branch", () => {
		initializeDataBranch(OPTIONS);

		const commands = vi.mocked(execute).mock.calls.map(([params]) => params.args.join(" "));

		expect(commands.slice(0, 4)).toEqual([
			"rev-parse --is-inside-work-tree",
			"config user.name github-actions[bot]",
			"config user.email github-actions[bot]@users.noreply.github.com",
			`${AUTH_ARGS.join(" ")} ls-remote --heads origin ${BRANCH}`,
		]);
	});

	it("adds the worktree from the remote branch when it already exists", () => {
		remoteHasBranch();

		initializeDataBranch(OPTIONS);

		expect(ranGit(...AUTH_ARGS, "fetch", "origin", BRANCH)).toBe(true);
		expect(ranGit("worktree", "add", DATA_DIR, `origin/${BRANCH}`)).toBe(true);
		expect(ranGit("checkout", "--orphan", BRANCH)).toBe(false);
	});

	it("lets a failing remote probe through instead of reading it as an absent branch", () => {
		failGitWhen({ matches: isRemoteProbe, error: new Error("fatal: could not read Username for https://github.com") });

		expect(() => initializeDataBranch(OPTIONS)).toThrow(/could not read Username/);
		expect(ranGit("checkout", "--orphan", BRANCH)).toBe(false);
	});

	it("authenticates the remote probe and the fetch", () => {
		remoteHasBranch();

		initializeDataBranch(OPTIONS);

		const remoteCalls = vi
			.mocked(execute)
			.mock.calls.map(([params]) => params.args)
			.filter((args) => args.includes("ls-remote") || args.includes("fetch"));

		expect(remoteCalls).toHaveLength(2);
		for (const args of remoteCalls) {
			expect(args.slice(0, 2)).toEqual(AUTH_ARGS);
		}
		expect(core.setSecret).toHaveBeenCalledWith(CREDENTIAL);
	});

	it("adds exactly one header, so it cannot duplicate itself", () => {
		remoteHasBranch();

		initializeDataBranch(OPTIONS);

		const probe = vi
			.mocked(execute)
			.mock.calls.map(([params]) => params.args)
			.find((args) => args.includes("ls-remote"));

		expect((probe ?? []).filter((arg) => arg.startsWith("http.extraheader="))).toHaveLength(1);
	});

	it("throws an actionable error when not inside a checked-out repository", () => {
		failGitWhen({ matches: isRepositoryProbe, error: new Error(GIT_REPOSITORY_PROBE_FAILURE(NOT_A_REPOSITORY)) });

		expect(() => initializeDataBranch(OPTIONS)).toThrow(CHECKOUT_INSTRUCTION);
		expect(ranGit("config", "user.name", "github-actions[bot]")).toBe(false);
	});

	it.each([
		{ label: "a checkout git refuses as unsafe", detail: DUBIOUS_OWNERSHIP },
		{ label: "a git that is not installed", detail: "spawnSync git ENOENT" },
		{ label: "a git that exits without a reason", detail: "Unknown error" },
	])("rethrows $label with git's own text instead of the checkout instruction", ({ detail }) => {
		const failure = GIT_REPOSITORY_PROBE_FAILURE(detail);

		failGitWhen({ matches: isRepositoryProbe, error: new Error(failure) });

		expect(() => initializeDataBranch(OPTIONS)).toThrow(failure);
		expect(() => initializeDataBranch(OPTIONS)).not.toThrow(CHECKOUT_INSTRUCTION);
		expect(ranGit("config", "user.name", "github-actions[bot]")).toBe(false);
	});

	it("removes a stale worktree left on disk", () => {
		vi.mocked(fs.existsSync).mockReturnValue(true);

		initializeDataBranch(OPTIONS);

		expect(ranGit("worktree", "remove", DATA_DIR, "--force")).toBe(true);
	});

	it("carries on when the stale worktree cannot be removed", () => {
		vi.mocked(fs.existsSync).mockReturnValue(true);
		failGitWhen({ matches: isWorktreeRemove });

		expect(() => initializeDataBranch(OPTIONS)).not.toThrow();
		expect(core.debug).toHaveBeenCalledWith(`Could not remove existing worktree at ${DATA_DIR}, proceeding anyway`);
	});

	it("creates an orphan branch when the remote branch does not exist", () => {
		initializeDataBranch(OPTIONS);

		expect(core.info).toHaveBeenCalledWith(`Branch "${BRANCH}" does not exist on remote, will create it`);
		expect(ranGit("worktree", "add", "--detach", DATA_DIR)).toBe(true);
		expect(ranGit("checkout", "--orphan", BRANCH)).toBe(true);
		expect(ranGit("commit", "--allow-empty", "-m", "Initialize star tracker data")).toBe(true);
		expect(ranGit(...AUTH_ARGS, "fetch", "origin", BRANCH)).toBe(false);
	});

	it("runs the orphan subcommands inside the worktree", () => {
		initializeDataBranch(OPTIONS);

		const inWorktree = vi
			.mocked(execute)
			.mock.calls.map(([params]) => params)
			.filter((params) => params.options !== undefined);

		expect(inWorktree.map((params) => params.args[0])).toEqual(["checkout", "rm", "commit"]);

		for (const params of inWorktree) {
			expect(params.options).toEqual({ cwd: path.resolve(DATA_DIR) });
		}
	});

	it("carries on when the new orphan branch has nothing to clear", () => {
		failGitWhen({ matches: (args) => args.includes("rm") });

		expect(() => initializeDataBranch(OPTIONS)).not.toThrow();
		expect(core.debug).toHaveBeenCalledWith("Nothing to remove on the new orphan branch, proceeding anyway");
	});

	it("refuses to create the branch on a read-only run", () => {
		expect(() => initializeDataBranch({ ...OPTIONS, readOnly: true })).toThrow(
			/does not exist on the remote and this is a read-only run/,
		);
		expect(ranGit("checkout", "--orphan", BRANCH)).toBe(false);
	});
});

describe("cleanup", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(execute).mockReturnValue("");
	});

	it("removes the worktree", () => {
		cleanup("/data");

		expect(ranGit("worktree", "remove", "/data", "--force")).toBe(true);
	});

	it("never rethrows, so it is safe in a finally", () => {
		failGitWhen({ matches: isWorktreeRemove, error: new Error("Worktree not found") });

		expect(() => cleanup("/data")).not.toThrow();
		expect(core.debug).toHaveBeenCalledWith('Worktree cleanup for "/data" failed, it may have already been removed');
	});
});
