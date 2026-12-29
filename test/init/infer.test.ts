import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import {
	inferSchema,
	renderSchemaJson,
	renderSchemaTs,
} from "../../src/init/infer.ts";
import { parseDotenv } from "../../src/parse/dotenv.ts";
import { defineSchema, e } from "../../src/schema/builders.ts";
import { compileJsonSchema } from "../../src/schema/json.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

describe("inferSchema", () => {
	it("infers port, boolean, int, url and string", () => {
		const raw = [
			"PORT=3000",
			"METRICS_PORT=9090",
			"DEBUG=true",
			"VERBOSE=false",
			"WORKERS=4",
			"ZERO_ONE=1",
			"PADDED=0808",
			"PLUS_NUM=+42",
			"APP_URL=https://example.com/app",
			"APP_NAME=my-app",
		].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const schema = inferSchema(parsed, raw);

		expect(schema.vars.PORT?.type).toBe("port");
		expect(schema.vars.METRICS_PORT?.type).toBe("port");
		expect(schema.vars.DEBUG?.type).toBe("boolean");
		expect(schema.vars.VERBOSE?.type).toBe("boolean");
		expect(schema.vars.WORKERS?.type).toBe("int");
		expect(schema.vars.ZERO_ONE?.type).toBe("int");
		expect(schema.vars.PADDED?.type).toBe("string");
		expect(schema.vars.PLUS_NUM?.type).toBe("string");
		expect(schema.vars.APP_URL?.type).toBe("url");
		expect(schema.vars.APP_NAME?.type).toBe("string");

		for (const spec of Object.values(schema.vars)) {
			expect(spec.required).toBe(true);
			expect(spec.default).toBeUndefined();
		}
	});

	it("marks secret-ish names as secret", () => {
		const raw = [
			"API_KEY=changeme",
			"JWT_SECRET=changeme",
			"DB_PASSWORD=changeme",
			"AUTH_TOKEN=changeme",
			"PUBLIC_NAME=hello",
		].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const schema = inferSchema(parsed, raw);

		expect(schema.vars.API_KEY?.secret).toBe(true);
		expect(schema.vars.JWT_SECRET?.secret).toBe(true);
		expect(schema.vars.DB_PASSWORD?.secret).toBe(true);
		expect(schema.vars.AUTH_TOKEN?.secret).toBe(true);
		expect(schema.vars.PUBLIC_NAME?.secret).toBe(false);
	});

	it("uses the preceding comment as description", () => {
		const raw = ["# HTTP server port", "PORT=3000", "", "HOST=localhost"].join(
			"\n",
		);
		const parsed = parseDotenv(raw, ".env.example");
		const schema = inferSchema(parsed, raw);

		expect(schema.vars.PORT?.description).toBe("HTTP server port");
		expect(schema.vars.HOST?.description).toBeUndefined();
	});

	it("rendered TS and JSON compile back to the same schema", () => {
		const raw = [
			"# HTTP port",
			"PORT=3000",
			"DEBUG=false",
			"API_KEY=placeholder",
			"BASE_URL=https://example.com",
		].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const s = inferSchema(parsed, raw);

		const json = renderSchemaJson(s);
		const compiled = compileJsonSchema(JSON.parse(json));
		expect(compiled).toEqual(s);

		const ts = renderSchemaTs(s);
		expect(ts).toContain('import { defineSchema, e } from "envguard";');
		expect(ts).toContain('PORT: e.port().description("HTTP port"),');
		expect(ts).toContain("API_KEY: e.string().secret(),");
	});

	it("drops commented-out assignments and secret-like comments from descriptions", () => {
		const token = ["gh", "p_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
		const raw = [
			`# OLD_TOKEN=${token}`,
			"GH_TOKEN=placeholder",
			"# export OTHER_KEY = something",
			"OTHER_KEY=placeholder",
			`# rotate ${token} monthly`,
			"ROTATE_KEY=placeholder",
		].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const dropped: number[] = [];
		const s = inferSchema(parsed, raw, (line) => dropped.push(line));

		expect(s.vars.GH_TOKEN?.description).toBeUndefined();
		expect(s.vars.OTHER_KEY?.description).toBeUndefined();
		expect(s.vars.ROTATE_KEY?.description).toBeUndefined();
		expect(dropped).toEqual([1, 3, 5]);

		const json = renderSchemaJson(s);
		const ts = renderSchemaTs(s);
		expect(json).not.toContain(token);
		expect(ts).not.toContain(token);
	});

	it("does not treat lines inside multi-line quoted values as comments", () => {
		const raw = ['DB="a', '# not a comment"', "PORT=3000"].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const s = inferSchema(parsed, raw);

		expect(s.vars.DB).toBeDefined();
		expect(s.vars.PORT?.description).toBeUndefined();
	});

	it("skips __proto__ while keeping constructor and toString as own properties", () => {
		const raw = ["__proto__=bad", "constructor=ok", "toString=ok"].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const s = inferSchema(parsed, raw);

		expect(Object.hasOwn(s.vars, "__proto__")).toBe(false);
		expect(Object.getPrototypeOf(s.vars)).toBeNull();
		expect(Object.hasOwn(s.vars, "constructor")).toBe(true);
		expect(Object.hasOwn(s.vars, "toString")).toBe(true);
		expect(() =>
			compileJsonSchema(JSON.parse(renderSchemaJson(s))),
		).not.toThrow();
	});

	it("strips control characters and truncates descriptions at 200 chars", () => {
		const longDesc = "a".repeat(250);
		const raw = ["# hello\x1b[31mworld", "A=1", `# ${longDesc}`, "B=2"].join(
			"\n",
		);
		const parsed = parseDotenv(raw, ".env.example");
		const s = inferSchema(parsed, raw);

		expect(s.vars.A?.description).toBe("hello\\x1b[31mworld");
		expect(s.vars.B?.description?.length).toBe(200);
	});

	it("evaluates TS and JSON drafts to equal schemas and passes runCheck", async () => {
		const raw = [
			"PORT=3000",
			"DEBUG=true",
			"WORKERS=4",
			"APP_URL=https://example.com",
			"APP_NAME=my-app",
		].join("\n");
		const parsed = parseDotenv(raw, ".env.example");
		const s = inferSchema(parsed, raw);

		const json = renderSchemaJson(s);
		const jsonSchema = compileJsonSchema(JSON.parse(json));
		expect(jsonSchema).toEqual(s);

		const tsCode = renderSchemaTs(s)
			.replace('import { defineSchema, e } from "envguard";', "")
			.replace("export default ", "return ");
		const tsSchema = new Function("defineSchema", "e", tsCode)(defineSchema, e);
		expect(tsSchema).toEqual(s);
		expect(
			renderSchemaTs({ vars: s.vars, options: { strict: true } }),
		).toContain("}, { strict: true });");

		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": json,
				"/workspace/.env.example": raw,
			},
		});
		const exitCode = await main(
			["check", "--env", ".env.example", "--schema", "env.schema.json"],
			io,
		);
		expect(exitCode).toBe(0);
	});
});
