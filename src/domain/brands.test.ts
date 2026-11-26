import { describe, expect, it } from "vitest";
import { isDataBranchName, isRepositoryFullName, toDataBranchName, toRepositoryFullName } from "./brands";

describe("isRepositoryFullName", () => {
	it.each(["user/repo", "org/my-repo.js", 'o&<">/r', "user/repo<b>"])("accepts the owner and name of %j", (value) => {
		expect(isRepositoryFullName(value)).toBe(true);
	});

	it.each(["", "repo", "/repo", "user/", "a/b/c", "//"])("rejects %j, which is not one owner and one name", (value) => {
		expect(isRepositoryFullName(value)).toBe(false);
	});

	it.each([undefined, null, 5, ["user/repo"], { fullName: "user/repo" }])(
		"rejects %j, which is not a string",
		(value) => {
			expect(isRepositoryFullName(value)).toBe(false);
		},
	);
});

describe("toRepositoryFullName", () => {
	it("hands back the string it was given", () => {
		expect(toRepositoryFullName("user/repo")).toBe("user/repo");
	});

	it("names the value it rejects", () => {
		expect(() => toRepositoryFullName("repo")).toThrow('"repo" is not a repository full name');
	});
});

describe("isDataBranchName", () => {
	it.each(["star-tracker-data", "data", "a/b", "release/v1.0", "x.lock.y"])("accepts %j", (value) => {
		expect(isDataBranchName(value)).toBe(true);
	});

	it.each([
		"",
		"@",
		"has space",
		"tilde~",
		"caret^",
		"colon:",
		"question?",
		"star*",
		"bracket[",
		"back\\slash",
		"two..dots",
		"double//slash",
		"dot/.hidden",
		"at@{brace",
		"-leading",
		".leading",
		"/leading",
		"trailing/",
		"trailing.",
		"branch.lock",
		"bell\u0007",
		"del\u007f",
	])("rejects %j", (value) => {
		expect(isDataBranchName(value)).toBe(false);
	});

	it.each([undefined, null, 5, ["data"]])("rejects %j, which is not a string", (value) => {
		expect(isDataBranchName(value)).toBe(false);
	});
});

describe("toDataBranchName", () => {
	it("hands back the string it was given", () => {
		expect(toDataBranchName("star-tracker-data")).toBe("star-tracker-data");
	});

	it("names the value it rejects", () => {
		expect(() => toDataBranchName("-data")).toThrow('"-data" is not a valid git branch name');
	});
});
