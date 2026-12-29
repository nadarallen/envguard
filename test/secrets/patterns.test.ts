import { describe, expect, it } from "vitest";
import {
	isPlaceholder,
	matchKnownPattern,
	PATTERNS,
} from "../../src/secrets/patterns.ts";
import { fakeSecretForPattern, fakeToken } from "../helpers/fake-secrets.ts";

describe("patterns", () => {
	it.each(PATTERNS)("every pattern matches its fake sample: $id", (pattern) => {
		const sample = fakeSecretForPattern(pattern.id);
		const match = matchKnownPattern(sample);
		expect(match).toEqual({ id: pattern.id, label: pattern.label });
	});

	it("patterns do not match near-misses", () => {
		const awsNearMiss = ["AK", "IA", "IOSFODNN7EXAMPL"].join(""); // AKIA + 15 chars
		const ghNearMiss = ["ghp", "_", "a".repeat(35)].join(""); // ghp_ + 35 chars
		expect(matchKnownPattern(awsNearMiss)).toBeNull();
		expect(matchKnownPattern(ghNearMiss)).toBeNull();
	});

	it("isPlaceholder recognises common placeholders", () => {
		expect(isPlaceholder("changeme")).toBe(true);
		expect(isPlaceholder("  <token>  ")).toBe(true);
		expect(isPlaceholder("your-api-key")).toBe(true);
		expect(isPlaceholder(["$", "{VAR}"].join(""))).toBe(true);
		expect(isPlaceholder("xxxx")).toBe(true);
		expect(isPlaceholder(fakeToken("base64", 32))).toBe(false);
	});

	it("all pattern regexes run in linear time on 64 KiB input", () => {
		const payload = "a".repeat(64 * 1024);
		for (const pattern of PATTERNS) {
			let bestMs = Number.POSITIVE_INFINITY;
			for (let i = 0; i < 3; i++) {
				const start = performance.now();
				pattern.re.test(payload);
				const elapsed = performance.now() - start;
				if (elapsed < bestMs) bestMs = elapsed;
			}
			expect(bestMs).toBeLessThan(50);
		}
	});

	it("does not match in the middle of a word", () => {
		expect(matchKnownPattern("task-abcdefghijklmnopqrstuv")).toBeNull();
		expect(
			matchKnownPattern(["my", "AK", "IA", "1234567890ABCDEF"].join("")),
		).toBeNull();
	});

	it("matches when an underscore comes before the token", () => {
		const key = ["prefix_", "sk-", "ant-", "a".repeat(24)].join("");
		expect(matchKnownPattern(key)?.id).toBe("anthropic-api-key");
	});

	it.each([
		"AKIA-",
		"ghp_-",
		"github_pat_-",
		"sk_live_-",
		"xoxb--",
		"AIza-",
		"sk-",
		"eyJ-",
		"-----BEGIN ",
	])("stays fast on 64 KiB of the prefix %s", (prefix) => {
		const big = prefix.repeat(Math.ceil(65_536 / prefix.length));
		const start = performance.now();
		matchKnownPattern(big);
		expect(performance.now() - start).toBeLessThan(500);
	});
});
