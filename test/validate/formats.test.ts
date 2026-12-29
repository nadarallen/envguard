import { describe, expect, it } from "vitest";
import type { VarSpec } from "../../src/schema/model.ts";
import { coerce } from "../../src/validate/formats.ts";

function spec(overrides: Partial<VarSpec> & Pick<VarSpec, "type">): VarSpec {
	return {
		required: true,
		secret: false,
		...overrides,
	};
}

describe("coerce", () => {
	it.each([
		["42", true, 42],
		["-1", true, -1],
		["-0", true, 0],
		["4.2", false, undefined],
		["", false, undefined],
		[" 42 ", false, undefined],
		["9007199254740993", false, undefined],
	])(
		"int accepts integers and rejects decimals, blanks and unsafe values (%s)",
		(raw, ok, expected) => {
			const res = coerce(spec({ type: "int" }), raw);
			expect(res.ok).toBe(ok);
			if (res.ok) {
				expect(res.value).toBe(expected);
			}
		},
	);

	it.each([
		["1e3", true, 1000],
		["-3.14", true, -3.14],
		["0", true, 0],
		["NaN", false, undefined],
		["Infinity", false, undefined],
		["0x10", false, undefined],
		[" ", false, undefined],
		["", false, undefined],
	])("number accepts finite numbers only (%s)", (raw, ok, expected) => {
		const res = coerce(spec({ type: "number" }), raw);
		expect(res.ok).toBe(ok);
		if (res.ok) {
			expect(res.value).toBe(expected);
		}
	});

	it.each([
		["true", true, true],
		["TRUE", true, true],
		["1", true, true],
		["yes", true, true],
		["YES", true, true],
		["on", true, true],
		["false", true, false],
		["FALSE", true, false],
		["0", true, false],
		["no", true, false],
		["NO", true, false],
		["off", true, false],
		["maybe", false, undefined],
	])("boolean accepts the documented spellings (%s)", (raw, ok, expected) => {
		const res = coerce(spec({ type: "boolean" }), raw);
		expect(res.ok).toBe(ok);
		if (res.ok) {
			expect(res.value).toBe(expected);
		}
	});

	it.each([
		["postgres://u@h/db", ["postgres"], true],
		["http://x", ["postgres"], false],
		["not a url", ["postgres"], false],
		["https://example.com/a", undefined, true],
	])(
		"url validates syntax and protocol allowlist (%s)",
		(raw, protocols, ok) => {
			const res = coerce(
				spec(protocols ? { type: "url", protocols } : { type: "url" }),
				raw,
			);
			expect(res.ok).toBe(ok);
		},
	);

	it.each([
		["443", true, 443],
		["+80", true, 80],
		["0", false, undefined],
		["65536", false, undefined],
		["80a", false, undefined],
	])("port accepts 1..65535 (%s)", (raw, ok, expected) => {
		const res = coerce(spec({ type: "port" }), raw);
		expect(res.ok).toBe(ok);
		if (res.ok) {
			expect(res.value).toBe(expected);
		}
	});

	it.each([
		["a@b.co", true],
		["a@b", false],
		["a b@c.d", false],
	])("email uses the pragmatic pattern (%s)", (raw, ok) => {
		const res = coerce(spec({ type: "email" }), raw);
		expect(res.ok).toBe(ok);
	});

	it.each([
		["Prod", ["Prod", "Dev"], true],
		["prod", ["Prod", "Dev"], false],
	])("enum is case-sensitive (%s)", (raw, values, ok) => {
		const res = coerce(spec({ type: "enum", values }), raw);
		expect(res.ok).toBe(ok);
		if (!res.ok) {
			expect(res.reason).toContain("Prod, Dev");
		}
	});

	it.each([
		['{"a":1}', true, { a: 1 }],
		["{a:1}", false, undefined],
	])(
		"json parses objects and reports syntax errors (%s)",
		(raw, ok, expected) => {
			const res = coerce(spec({ type: "json" }), raw);
			expect(res.ok).toBe(ok);
			if (res.ok) {
				expect(res.value).toEqual(expected);
			}
		},
	);

	it.each([
		[spec({ type: "int", min: 1, max: 10 }), "5", true],
		[spec({ type: "int", min: 1, max: 10 }), "0", false],
		[spec({ type: "int", min: 1, max: 10 }), "11", false],
		[spec({ type: "string", min: 2, max: 4 }), "ab", true],
		[spec({ type: "string", min: 2, max: 4 }), "a", false],
		[spec({ type: "string", min: 2, max: 4 }), "abcde", false],
		[spec({ type: "string", min: 2, max: 2 }), "👍🏽", true],
	])(
		"min and max apply to numbers by value and strings by length",
		(s, raw, ok) => {
			const res = coerce(s, raw);
			expect(res.ok).toBe(ok);
		},
	);

	it.each([
		["^[a-z]+$", "abc", true],
		["^[a-z]+$", "abc1", false],
		["a|b", "ax", false],
	])("pattern must match the whole value (%s, %s)", (pattern, raw, ok) => {
		const res = coerce(spec({ type: "string", pattern }), raw);
		expect(res.ok).toBe(ok);
	});

	it.each([
		[spec({ type: "int", secret: true }), ["bad", "secret", "int"].join("-")],
		[spec({ type: "url", secret: true }), ["not", "a", "url"].join("-")],
		[spec({ type: "json", secret: true }), ["{bad", "json"].join(":")],
		[
			spec({ type: "string", secret: true, pattern: "^[a-z]+$" }),
			["bad", "123"].join("_"),
		],
	])("secret specs never echo the raw value in reasons", (s, raw) => {
		const res = coerce(s, raw);
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.reason).not.toContain(raw);
		}
	});

	it.each([
		["a@b.co", true],
		["a.b+c@d.e.fr", true],
		["a@b", false],
		["@b.co", false],
		["a@@b.co", false],
		["a b@c.de", false],
		["a@.co", false],
		["a@co.", false],
	])("email %s", (raw, ok) => {
		expect(coerce(spec({ type: "email" }), raw).ok).toBe(ok);
	});

	it("checks a very long email value quickly", () => {
		const start = performance.now();
		expect(coerce(spec({ type: "email" }), `a@${".".repeat(65536)}@`).ok).toBe(
			false,
		);
		expect(performance.now() - start).toBeLessThan(1000);
	});
});
