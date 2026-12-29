import { afterEach, describe, expect, it, vi } from "vitest";
import {
	compileJsonSchema,
	createEnv,
	defineSchema,
	EnvValidationError,
	e,
} from "../../src/index.ts";
import { fakeToken } from "../helpers/fake-secrets.ts";

describe("createEnv", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("returns typed, coerced values", () => {
		const schema = defineSchema({
			PORT: e.port(),
			DEBUG: e.boolean().default(false),
			OPT: e.string().optional(),
		});

		const env = createEnv(schema, {
			source: { PORT: "8080" },
		});

		expect(env.PORT).toBe(8080);
		expect(env.DEBUG).toBe(false);
		expect(env.OPT).toBeUndefined();
		expect(Object.keys(env)).toEqual(["PORT", "DEBUG", "OPT"]);
	});

	it("throws one error listing every problem", () => {
		const schema = defineSchema({
			PORT: e.port(),
			HOST: e.string(),
			MODE: e.enum(["dev", "prod"]),
		});

		let caught: unknown;
		try {
			createEnv(schema, {
				source: { PORT: "not-a-port", MODE: "staging" },
			});
		} catch (err) {
			caught = err;
		}

		expect(caught).toBeInstanceOf(EnvValidationError);
		const err = caught as EnvValidationError;
		expect(err.name).toBe("EnvValidationError");
		expect(err.diagnostics.length).toBe(3);
		expect(err.message.startsWith("Invalid environment:\n")).toBe(true);
		const bullets = err.message
			.split("\n")
			.filter((line) => line.startsWith("  - "));
		expect(bullets.length).toBe(3);
	});

	it("error message never contains secret values", () => {
		const secretVal = fakeToken("base64", 24);
		const schema = defineSchema({
			API_KEY: e.string().secret().min(100),
		});

		let caught: unknown;
		try {
			createEnv(schema, {
				source: { API_KEY: secretVal },
			});
		} catch (err) {
			caught = err;
		}

		expect(caught).toBeInstanceOf(EnvValidationError);
		const err = caught as EnvValidationError;
		expect(err.message).not.toContain(secretVal);
		expect(err.toString()).not.toContain(secretVal);
		expect(JSON.stringify(err.diagnostics)).not.toContain(secretVal);
	});

	it("result is frozen", () => {
		const schema = defineSchema({
			PORT: e.port(),
		});

		const env = createEnv(schema, { source: { PORT: "3000" } });
		expect(Object.isFrozen(env)).toBe(true);
		expect(() => {
			(env as Record<string, unknown>).PORT = 4000;
		}).toThrow(TypeError);
	});

	it("defaults to process.env", () => {
		const schema = defineSchema({
			PORT: e.port(),
		});
		vi.stubEnv("PORT", "9090");

		const env = createEnv(schema);
		expect(env.PORT).toBe(9090);
	});

	it("accepts a plain Schema and returns Record<string, unknown>", () => {
		const schema = compileJsonSchema({
			vars: {
				PORT: { type: "port" },
			},
		});

		const env = createEnv(schema, { source: { PORT: "8080" } });
		expect(env.PORT).toBe(8080);
	});
});
