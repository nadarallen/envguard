import { defineSchema, e } from "envguard";

const defaultPort: number = 8080;

export default defineSchema({
	PORT: e.port().default(defaultPort),
});
