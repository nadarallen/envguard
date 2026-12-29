import { describe, expect, it } from "vitest";
import {
	charsetOf,
	isHighEntropy,
	shannonEntropy,
} from "../../src/secrets/entropy.ts";
import { fakeToken } from "../helpers/fake-secrets.ts";

describe("entropy", () => {
	it("entropy of a repeated char is zero", () => {
		expect(shannonEntropy("aaaa")).toBe(0);
	});

	it("entropy of a uniform 16-symbol string is 4", () => {
		expect(shannonEntropy("0123456789abcdef")).toBeCloseTo(4, 9);
	});

	it("classifies hex and base64 charsets", () => {
		expect(charsetOf("0123456789abcdefABCDEF")).toBe("hex");
		expect(charsetOf("abcXYZ012+/=")).toBe("base64");
		expect(charsetOf("abc_XYZ-012")).toBe("base64");
		expect(charsetOf("hello world!")).toBe("other");
		expect(charsetOf("")).toBe("other");
	});

	it("flags random base64 tokens and ignores English words", () => {
		const token = fakeToken("base64", 40);
		expect(isHighEntropy(token)).toBe(true);
		expect(isHighEntropy("correcthorsebatterystaple")).toBe(false);
	});

	it("does not flag UUIDs", () => {
		expect(isHighEntropy("550e8400-e29b-41d4-a716-446655440000")).toBe(false);
	});

	it("flags random 40-char hex strings and ignores other charsets", () => {
		const hexToken = fakeToken("hex", 40);
		expect(isHighEntropy(hexToken)).toBe(true);
		expect(isHighEntropy("a!@#$%^&*()b!@#$%^&*()c!@#$%^&*()")).toBe(false);
	});
});
