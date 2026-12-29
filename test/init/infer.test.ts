import { describe, expect, it } from "vitest";
import {
	inferSchema,
	renderSchemaJson,
	renderSchemaTs,
} from "../../src/init/infer.ts";
import { parseDotenv } from "../../src/parse/dotenv.ts";
import { compileJsonSchema } from "../../src/schema/json.ts";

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
});
