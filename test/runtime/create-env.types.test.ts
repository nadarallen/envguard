import { describe, expectTypeOf, it } from "vitest";
import {
	compileJsonSchema,
	createEnv,
	defineSchema,
	e,
} from "../../src/index.ts";

describe("createEnv types", () => {
	it("createEnv infers optional keys as possibly undefined", () => {
		const schema = defineSchema({
			PORT: e.port(),
			MODE: e.enum(["dev", "prod"]),
			OPT: e.string().optional(),
			CFG: e.json<{ enabled: boolean }>(),
		});

		const env = createEnv(schema, {
			source: {
				PORT: "8080",
				MODE: "dev",
				CFG: '{"enabled":true}',
			},
		});

		expectTypeOf(env.PORT).toEqualTypeOf<number>();
		expectTypeOf(env.MODE).toEqualTypeOf<"dev" | "prod">();
		expectTypeOf(env.OPT).toEqualTypeOf<string | undefined>();
		expectTypeOf(env.CFG).toEqualTypeOf<{ enabled: boolean }>();
		expectTypeOf(env).toEqualTypeOf<
			Readonly<{
				PORT: number;
				MODE: "dev" | "prod";
				OPT: string | undefined;
				CFG: { enabled: boolean };
			}>
		>();
	});

	it("plain Schema returns Readonly<Record<string, unknown>>", () => {
		const schema = compileJsonSchema({
			vars: {
				PORT: { type: "port" },
			},
		});

		const env = createEnv(schema, { source: { PORT: "8080" } });
		expectTypeOf(env).toEqualTypeOf<Readonly<Record<string, unknown>>>();
	});
});
