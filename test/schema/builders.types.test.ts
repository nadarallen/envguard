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
});
