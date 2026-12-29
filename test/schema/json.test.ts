import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defineSchema, e } from "../../src/schema/builders.ts";
import { compileJsonSchema } from "../../src/schema/json.ts";
import { SchemaError } from "../../src/schema/model.ts";

describe("compileJsonSchema", () => {
	it("compiles a valid document", () => {
		const fixturePath = resolve(
			import.meta.dirname,
			"../fixtures/schemas/valid.json",
		);
		const doc = JSON.parse(readFileSync(fixturePath, "utf8")) as unknown;
		const schema = compileJsonSchema(doc, fixturePath);

		expect(schema.options).toEqual({ strict: false });
		expect(schema.vars.PORT).toEqual({
			type: "port",
			required: true,
			secret: false,
			default: 3000,
			description: "HTTP port",
		});
		expect(schema.vars.NODE_ENV).toEqual({
			type: "enum",
			required: true,
			secret: false,
			values: ["development", "test", "production"],
			default: "development",
		});
		expect(schema.vars.DATABASE_URL).toEqual({
			type: "url",
			required: true,
			secret: true,
			protocols: ["postgres", "postgresql"],
		});
		expect(schema.vars.SENTRY_DSN).toEqual({
			type: "url",
			required: false,
			secret: false,
		});
	});

	it("JSON and builder forms compile to the same model", () => {
		const fromBuilder = defineSchema(
			{
				APP_NAME: e
					.string()
					.min(2)
					.max(40)
					.pattern(/^[a-z-]+$/),
				PORT: e.port().default(8080).description("Listen port"),
				LOG_LEVEL: e.enum(["debug", "info", "warn"]).default("info"),
				API_URL: e.url({ protocols: ["https"] }).optional(),
				ADMIN_EMAIL: e.email().secret(),
				ENABLE_METRICS: e.boolean().default(false),
			},
			{ strict: true },
		);

		const fromJson = compileJsonSchema({
			strict: true,
			vars: {
				APP_NAME: {
					type: "string",
					min: 2,
					max: 40,
					pattern: "^[a-z-]+$",
				},
				PORT: {
					type: "port",
					default: 8080,
					description: "Listen port",
				},
				LOG_LEVEL: {
					type: "enum",
					values: ["debug", "info", "warn"],
					default: "info",
				},
				API_URL: {
					type: "url",
					protocols: ["https"],
					optional: true,
				},
				ADMIN_EMAIL: {
					type: "email",
					secret: true,
				},
				ENABLE_METRICS: {
					type: "boolean",
					default: false,
				},
			},
		});

		expect(fromJson).toEqual({
			vars: fromBuilder.vars,
			options: fromBuilder.options,
		});
	});

	it("rejects unknown types", () => {
		expect(() =>
			compileJsonSchema({ vars: { X: { type: "uuid" } } }, "env.schema.json"),
		).toThrowError(SchemaError);
		try {
			compileJsonSchema({ vars: { X: { type: "uuid" } } }, "env.schema.json");
		} catch (err) {
			expect(err).toBeInstanceOf(SchemaError);
			const se = err as SchemaError;
			expect(se.path).toBe("env.schema.json");
			expect(se.message).toContain("/vars/X/type");
			expect(se.message.startsWith("env.schema.json")).toBe(true);
		}
	});

	it("rejects unknown properties to catch typos", () => {
		expect(() =>
			compileJsonSchema({
				vars: { PORT: { type: "port", optinal: true } },
			}),
		).toThrowError(/optinal/);
	});

	it("rejects enum without values and values on non-enum", () => {
		expect(() =>
			compileJsonSchema({ vars: { MODE: { type: "enum" } } }),
		).toThrowError(/\/vars\/MODE\/values/);

		expect(() =>
			compileJsonSchema({
				vars: { NAME: { type: "string", values: ["a", "b"] } },
			}),
		).toThrowError(/\/vars\/NAME\/values/);
	});

	it("rejects an invalid default", () => {
		expect(() =>
			compileJsonSchema({ vars: { COUNT: { type: "int", default: "abc" } } }),
		).toThrowError(/\/vars\/COUNT\/default/);
	});

	it("rejects non-object root and missing vars", () => {
		expect(() => compileJsonSchema([])).toThrowError(SchemaError);
		expect(() => compileJsonSchema({})).toThrowError(/\/vars/);
	});

	it("coerces numeric defaults given as strings and accepts empty vars", () => {
		const portSchema = compileJsonSchema({
			vars: {
				PORT: { type: "port", default: "3000" },
				RATIO: { type: "number", default: "1.5" },
			},
		});
		expect(portSchema.vars.PORT?.default).toBe(3000);
		expect(portSchema.vars.RATIO?.default).toBe(1.5);

		expect(() =>
			compileJsonSchema({
				vars: {
					PORT: { type: "port", default: "not-a-port" },
				},
			}),
		).toThrowError(SchemaError);

		const empty = compileJsonSchema({ vars: {} });
		expect(Object.keys(empty.vars)).toHaveLength(0);
	});

	it("rejects __proto__ key from JSON.parse without mutating prototype", () => {
		const raw = JSON.parse('{"vars":{"__proto__":{"type":"string"}}}');
		expect(() => compileJsonSchema(raw)).toThrowError(/__proto__/);
	});

	it("rejects optional: true together with default and bad field types", () => {
		expect(() =>
			compileJsonSchema({
				vars: { A: { type: "string", optional: true, default: "x" } },
			}),
		).toThrowError(/optional/);

		expect(() => compileJsonSchema({ vars: [] })).toThrowError(/\/vars/);
		expect(() => compileJsonSchema({ vars: { A: "string" } })).toThrowError(
			/\/vars\/A/,
		);
		expect(() =>
			compileJsonSchema({ vars: { A: { type: "enum", values: [1, 2] } } }),
		).toThrowError(/\/vars\/A\/values\/0/);
		expect(() =>
			compileJsonSchema({ vars: { A: { type: "string", secret: "yes" } } }),
		).toThrowError(/\/vars\/A\/secret/);
		expect(() =>
			compileJsonSchema({ vars: { A: { type: "string", min: "1" } } }),
		).toThrowError(/\/vars\/A\/min/);
		expect(() =>
			compileJsonSchema({ vars: { A: { type: "string", min: 5, max: 2 } } }),
		).toThrowError(/min/);
		expect(() =>
			compileJsonSchema({
				vars: { A: { type: "string", protocols: ["https"] } },
			}),
		).toThrowError(/\/vars\/A\/protocols/);
	});

	it("never includes secret default in error message and escapes pointers", () => {
		const secretDefault = ["sk", "live", "secret123"].join("_");
		try {
			compileJsonSchema({
				vars: {
					API_KEY: {
						type: "int",
						secret: true,
						default: secretDefault,
					},
				},
			});
			expect.unreachable("should have thrown");
		} catch (err) {
			expect(err).toBeInstanceOf(SchemaError);
			expect((err as SchemaError).message).not.toContain(secretDefault);
		}

		expect(() =>
			compileJsonSchema({
				vars: { PORT: { type: "port" } },
				"a/b~c": true,
			}),
		).toThrowError(/\/a~1b~0c/);
	});
});
