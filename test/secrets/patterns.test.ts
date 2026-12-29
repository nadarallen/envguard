import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	isPlaceholder,
	matchKnownPattern,
	PATTERNS,
} from "../../src/secrets/patterns.ts";
import { fakeSecretForPattern } from "../helpers/fake-secrets.ts";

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
		expect(isPlaceholder(crypto.randomBytes(24).toString("base64"))).toBe(
			false,
		);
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
});
