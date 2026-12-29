import { defineSchema, e } from "envguard";

export default defineSchema({
	PORT: e.port().default(3000),
});
