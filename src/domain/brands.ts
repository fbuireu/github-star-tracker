declare const repositoryFullNameBrand: unique symbol;
declare const dataBranchNameBrand: unique symbol;

export type RepositoryFullName = string & { readonly [repositoryFullNameBrand]: true };

export type DataBranchName = string & { readonly [dataBranchNameBrand]: true };

const REPOSITORY_FULL_NAME_PATTERN = /^[^/]+\/[^/]+$/;

export function isRepositoryFullName(value: unknown): value is RepositoryFullName {
	return typeof value === "string" && REPOSITORY_FULL_NAME_PATTERN.test(value);
}

export function toRepositoryFullName(value: string): RepositoryFullName {
	if (!isRepositoryFullName(value)) {
		throw new TypeError(`"${value}" is not a repository full name, which is an owner and a name joined by one "/".`);
	}

	return value;
}

const DATA_BRANCH_FORBIDDEN_PATTERN = /[\s~^:?*[\\]/;
const DATA_BRANCH_FORBIDDEN_SEQUENCES = ["..", "//", "/.", "@{"];
const ASCII_CONTROL_MAX = 31;
const ASCII_DELETE = 127;

function hasControlCharacter(value: string): boolean {
	return [...value].some((char) => {
		const code = char.codePointAt(0) ?? 0;

		return code <= ASCII_CONTROL_MAX || code === ASCII_DELETE;
	});
}

export function isDataBranchName(value: unknown): value is DataBranchName {
	return (
		typeof value === "string" &&
		value !== "" &&
		value !== "@" &&
		!DATA_BRANCH_FORBIDDEN_PATTERN.test(value) &&
		!hasControlCharacter(value) &&
		!DATA_BRANCH_FORBIDDEN_SEQUENCES.some((sequence) => value.includes(sequence)) &&
		!["-", ".", "/"].some((prefix) => value.startsWith(prefix)) &&
		!["/", ".", ".lock"].some((suffix) => value.endsWith(suffix))
	);
}

export function toDataBranchName(value: string): DataBranchName {
	if (!isDataBranchName(value)) {
		throw new TypeError(`"${value}" is not a valid git branch name for the Data Branch.`);
	}

	return value;
}
