import { describe, expectTypeOf, it } from "vitest";
import { defineSchema, e, type InferEnv } from "../../src/index.ts";

describe("schema builder types", () => {
	it("InferEnv maps builder outputs to TS types", () => {
		const s = defineSchema({
			PORT: e.port().default(3000),
			MODE: e.enum(["a", "b"]),
			NAME: e.string().optional(),
		});

		expectTypeOf<InferEnv<typeof s>>().toEqualTypeOf<{
			PORT: number;
			MODE: "a" | "b";
			NAME: string | undefined;
		}>();
	});

	it("default wins over optional in either order", () => {
		const s = defineSchema({
			A: e.string().default("x").optional(),
			B: e.string().optional().default("x"),
			C: e.int().default(1).optional(),
			D: e.int().optional().default(1),
		});

		expectTypeOf<InferEnv<typeof s>>().toEqualTypeOf<{
			A: string;
			B: string;
			C: number;
			D: number;
		}>();
	});
});
