import { describe, expect, it } from "vitest";
import { preview, redact } from "../../src/report/redact.ts";

describe("redact", () => {
	it("redact never contains the input", () => {
		const samples = [
			"alpha",
			"s3cr" + "et-value-123",
			"line1\nline2",
			"🔑🔒",
			"a".repeat(64),
		];
		for (const sample of samples) {
			const out = redact(sample);
			expect(out).not.toContain(sample);
			expect(out).toBe(`<redacted:${[...sample].length} chars>`);
		}
		expect(redact("")).toBe("<redacted:0 chars>");
	});

	it("preview truncates long values and escapes newlines", () => {
		const fifty = "a".repeat(50);
		expect(preview(fifty)).toBe(`${"a".repeat(40)}…`);
		expect(preview("a\nb")).toBe("a\\nb");
		expect(preview("a\r\tb\x1b[31m")).toBe("a\\r\\tb\\x1b[31m");
		expect(preview("🔑".repeat(5), 3)).toBe("🔑🔑🔑…");
	});
});
