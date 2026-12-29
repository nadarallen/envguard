import { describe, expect, it } from "vitest";
import { defineSchema, e, SchemaError } from "../../src/index.ts";

describe("schema builders", () => {
	it("names the variable when a value is not a builder", () => {
		const wrong = { vars: { PORT: e.port() } } as unknown as Parameters<
			typeof defineSchema
		>[0];
		expect(() => defineSchema(wrong)).toThrow(/"vars" must be a builder/);
	});

	it.each([
		[
			"string",
			e.string().default("abc"),
			{ type: "string", required: true, default: "abc", secret: false },
		],
		[
			"int",
			e.int().default(42),
			{ type: "int", required: true, default: 42, secret: false },
		],
		[
			"number",
			e.number().default(3.14),
			{ type: "number", required: true, default: 3.14, secret: false },
		],
		[
			"boolean",
			e.boolean().default(true),
			{ type: "boolean", required: true, default: true, secret: false },
		],
		[
			"url",
			e.url({ protocols: ["HTTPS:"] }).default("https://example.com"),
			{
				type: "url",
				required: true,
				default: "https://example.com",
				secret: false,
				protocols: ["https"],
			},
		],
		[
			"port",
			e.port().default(3000),
			{ type: "port", required: true, default: 3000, secret: false },
		],
		[
			"email",
			e.email().default("a@b.co"),
			{ type: "email", required: true, default: "a@b.co", secret: false },
		],
		[
			"enum",
			e.enum(["a", "b"]).default("a"),
			{
				type: "enum",
				required: true,
				default: "a",
				secret: false,
				values: ["a", "b"],
			},
		],
		[
			"json",
			e.json().default("{}"),
			{ type: "json", required: true, default: "{}", secret: false },
		],
	])(
		"builders produce the expected VarSpec (%s)",
		(_name, builder, expected) => {
			expect(builder.toSpec()).toEqual(expected);
		},
	);

	it("optional sets required false", () => {
		expect(e.string().optional().toSpec().required).toBe(false);
	});

	it("modifiers do not mutate the original builder", () => {
		const a = e.string();
		a.secret();
		a.optional();
		a.description("desc");
		expect(a.toSpec()).toEqual({
			type: "string",
			required: true,
			secret: false,
		});
	});

	it("enum requires a non-empty unique list", () => {
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		expect(() => e.enum([] as any)).toThrow(SchemaError);
		expect(() => e.enum(["a", "a"])).toThrow(SchemaError);
	});

	it("defineSchema rejects non-identifier keys", () => {
		expect(() => defineSchema({ "MY-KEY": e.string() })).toThrow(SchemaError);
		expect(() => defineSchema({ "1ABC": e.string() })).toThrow(SchemaError);
	});

	it("defineSchema rejects an invalid default", () => {
		expect(() => defineSchema({ PORT: e.port().default(70000) })).toThrow(
			/PORT/,
		);
	});

	it("min greater than max throws", () => {
		expect(() => e.int().min(5).max(1)).toThrow(SchemaError);
		expect(() => e.int().max(1).min(5)).toThrow(SchemaError);
	});

	it("default after optional makes it required-with-default", () => {
		const spec = e.string().optional().default("hi").toSpec();
		expect(spec.required).toBe(true);
		expect(spec.default).toBe("hi");
	});

	it("pattern on non-string types throws", () => {
		expect(() => e.int().pattern("^[0-9]+$")).toThrow(SchemaError);
		expect(() => e.boolean().pattern("true")).toThrow(SchemaError);
		expect(() => e.string().pattern(/abc/i)).toThrow(SchemaError);
	});

	it("rejects invalid pattern, min/max, and empty url protocols", () => {
		expect(() => e.string().pattern("[unclosed")).toThrow(SchemaError);
		expect(() => e.boolean().min(1)).toThrow(SchemaError);
		expect(() => e.enum(["a"]).max(1)).toThrow(SchemaError);
		expect(() => e.json().min(0)).toThrow(SchemaError);
		expect(() => e.int().min(Number.NaN)).toThrow(SchemaError);
		expect(() => e.int().max(Number.POSITIVE_INFINITY)).toThrow(SchemaError);
		expect(() => e.url({ protocols: [] })).toThrow(SchemaError);
	});

	it.each([
		["string at min", e.string().min(2).max(4).default("ab")],
		["string at max", e.string().min(2).max(4).default("abcd")],
		[
			"string with pattern",
			e
				.string()
				.pattern(/^[a-z]+$/)
				.default("abc"),
		],
		["int at min", e.int().min(1).max(10).default(1)],
		["int at max", e.int().min(1).max(10).default(10)],
		["number at min", e.number().min(0.5).max(1.5).default(0.5)],
		["number at max", e.number().min(0.5).max(1.5).default(1.5)],
		["port at min", e.port().min(80).max(443).default(80)],
		["port at max", e.port().min(80).max(443).default(443)],
		[
			"url with pattern",
			e.url().pattern("^https://.*").default("https://a.co"),
		],
		["email with min/max", e.email().min(6).max(20).default("a@b.co")],
	])("defineSchema accepts valid default (%s)", (_label, builder) => {
		expect(() => defineSchema({ KEY: builder })).not.toThrow();
	});

	it.each([
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["string non-string", e.string().default(123 as any)],
		["string below min", e.string().min(3).default("ab")],
		["string above max", e.string().max(2).default("abc")],
		[
			"string pattern mismatch",
			e
				.string()
				.pattern(/^[a-z]+$/)
				.default("123"),
		],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["int non-number", e.int().default(true as any)],
		["int float", e.int().default(1.5)],
		["int below min", e.int().min(5).default(4)],
		["int above max", e.int().max(5).default(6)],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["number non-number", e.number().default(true as any)],
		["number NaN", e.number().default(Number.NaN)],
		["number Infinity", e.number().default(Number.POSITIVE_INFINITY)],
		["number below min", e.number().min(1.5).default(1.4)],
		["number above max", e.number().max(1.5).default(1.6)],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["boolean non-boolean", e.boolean().default("true" as any)],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["port non-number", e.port().default(true as any)],
		["port float", e.port().default(3000.5)],
		["port 0", e.port().default(0)],
		["port 65536", e.port().default(65536)],
		["port below min", e.port().min(1000).default(80)],
		["port above max", e.port().max(1000).default(3000)],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["url non-string", e.url().default(123 as any)],
		["url invalid", e.url().default("not-a-url")],
		[
			"url disallowed protocol",
			e.url({ protocols: ["https"] }).default("http://example.com"),
		],
		["url below min", e.url().min(30).default("https://a.co")],
		["url above max", e.url().max(10).default("https://example.com")],
		[
			"url pattern mismatch",
			e.url().pattern("^https://api\\.").default("https://example.com"),
		],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["email non-string", e.email().default(123 as any)],
		["email invalid", e.email().default("not-an-email")],
		["email below min", e.email().min(10).default("a@b.co")],
		["email above max", e.email().max(5).default("a@b.co")],
		[
			"email pattern mismatch",
			e.email().pattern("@corp\\.com$").default("a@b.co"),
		],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["enum non-string", e.enum(["a", "b"]).default(1 as any)],
		// biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
		["enum unknown value", e.enum(["a", "b"]).default("c" as any)],
	])("defineSchema rejects invalid default (%s)", (_label, builder) => {
		expect(() => defineSchema({ KEY: builder })).toThrow(SchemaError);
	});

	it("secret default error does not leak the value", () => {
		const secretVal = ["sec", "ret", "_123"].join("");
		let err: unknown;
		try {
			defineSchema({ API_KEY: e.string().min(20).secret().default(secretVal) });
		} catch (caught) {
			err = caught;
		}
		expect(err).toBeInstanceOf(SchemaError);
		expect((err as SchemaError).message).toContain("API_KEY");
		expect((err as SchemaError).message).not.toContain(secretVal);
		expect((err as SchemaError).path).toBe("API_KEY");
	});

	it("defineSchema rejects __proto__ key and supports strict option", () => {
		const bad = Object.defineProperty({}, "__proto__", {
			value: e.string(),
			enumerable: true,
		});
		expect(() => defineSchema(bad)).toThrow(SchemaError);
		const s = defineSchema({ A: e.string() }, { strict: true });
		expect(s.options.strict).toBe(true);
	});
});
