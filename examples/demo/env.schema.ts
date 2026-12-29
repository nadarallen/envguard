import { defineSchema, e } from "envguard";

export default defineSchema({
	NODE_ENV: e
		.enum(["development", "test", "production"])
		.default("development")
		.description("Where the shop runs"),
	PORT: e.port().default(3000).description("HTTP port"),
	DATABASE_URL: e
		.url({ protocols: ["postgres", "postgresql"] })
		.secret()
		.description("PostgreSQL connection string"),
	SESSION_SECRET: e
		.string()
		.min(16)
		.secret()
		.description("Signs the session cookies"),
	COOKIE_SALT: e
		.string()
		.secret()
		.optional()
		.description("Mixed into the cookie signature"),
	SUPPORT_EMAIL: e.email().optional().description("Shown in the footer"),
	LOG_LEVEL: e
		.enum(["debug", "info", "warn", "error"])
		.default("info")
		.description("Least important message that is logged"),
});
