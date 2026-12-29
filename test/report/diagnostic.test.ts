import { describe, expect, it } from "vitest";
import {
	diag,
	RULES,
	sortDiagnostics,
	summarize,
} from "../../src/report/diagnostic.ts";

describe("diagnostic", () => {
	it("diag fills default severity from the rule table", () => {
		expect(diag("EG002", "x").severity).toBe("warning");
		expect(diag("EG001", "y").severity).toBe("error");
		expect(Object.keys(RULES)).toHaveLength(13);
	});

	it("sortDiagnostics orders by file, line, column, code", () => {
		const d1 = diag("EG003", "no file");
		const d2 = diag("EG002", "b", { file: "b.env", line: 1, column: 1 });
		const d3 = diag("EG005", "a2", { file: "a.env", line: 2, column: 1 });
		const d4 = diag("EG004", "a1c2", { file: "a.env", line: 1, column: 2 });
		const d5 = diag("EG003", "a1c1-b", { file: "a.env", line: 1, column: 1 });
		const d6 = diag("EG001", "a1c1-a", { file: "a.env", line: 1, column: 1 });

		const input = [d1, d2, d3, d4, d5, d6];
		const sorted = sortDiagnostics(input);

		expect(sorted).toEqual([d6, d5, d4, d3, d2, d1]);
		expect(input[0]).toBe(d1);
	});

	it("summarize counts errors and warnings", () => {
		const list = [
			diag("EG001", "err1"),
			diag("EG003", "err2"),
			diag("EG002", "warn1"),
		];
		expect(summarize(list)).toEqual({ errors: 2, warnings: 1 });
	});
});
