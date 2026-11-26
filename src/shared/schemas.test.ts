import { describe, expect, it } from "vitest";
import { RepositoryFullNameSchema } from "./schemas";

describe("RepositoryFullNameSchema", () => {
	it("passes an owner and a name through as they were", () => {
		const parsed = RepositoryFullNameSchema.safeParse("user/repo");

		expect(parsed.success && parsed.data).toBe("user/repo");
	});

	it.each(["repo", "a/b/c", ""])("rejects %j", (value) => {
		expect(RepositoryFullNameSchema.safeParse(value).success).toBe(false);
	});

	it.each([5, null, undefined, ["user/repo"]])("rejects %j as not a string before reading its shape", (value) => {
		const parsed = RepositoryFullNameSchema.safeParse(value);

		expect(!parsed.success && parsed.error.issues[0].code).toBe("invalid_type");
	});
});
