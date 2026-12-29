import { mkdtemp, rm, writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import { generateAccessor } from "../../src/generate/accessor.ts";
import { parseDotenv } from "../../src/parse/dotenv.ts";
import { createEnv } from "../../src/runtime/create-env.ts";
import { defineSchema, e } from "../../src/schema/builders.ts";
import { compileJsonSchema } from "../../src/schema/json.ts";
import { scanText } from "../../src/secrets/scan.ts";
import { fakeSecretForPattern, fakeToken } from "../helpers/fake-secrets.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

const token = fakeSecretForPattern("github-pat");

describe("assignments in ordinary code", () => {
	it.each([
		`const token = "${token}";`,
		`export const API_KEY = "${token}";`,
		`const apiKey: string = "${token}";`,
		`API_KEY := "${token}"`,
		`ENV API_KEY=${token}`,
		`- API_KEY=${token}`,
		`const options = { token: "${token}" };`,
		`config["token"] = "${token}";`,
		`apiKey={"${token}"}`,
		`token: {{ "${token}" }}`,
		`API_KEY={${token}}`,
		`token: { value: "${token}" }`,
	])("reports the token in line %#", (line) => {
		const found = scanText(`${line}\n`, { file: "a.ts", mode: "generic" });
		expect(found.map((d) => d.code)).toEqual(["EG020"]);
		expect(JSON.stringify(found)).not.toContain(token);
	});

	it.each([
		'const token = readToken("session");',
		"const apiKey: string = process.env.API_KEY;",
		'if (token === "none") return;',
		'const key: string = "name";',
		"  apiKey: options.apiKey,",
		`const digest = "${fakeToken("hex", 40)}";`,
	])("leaves harmless line %# alone", (line) => {
		expect(scanText(`${line}\n`, { file: "a.ts", mode: "generic" })).toEqual(
			[],
		);
	});
});

describe("a secret in a variable that is not marked secret", () => {
	const url = ["https://user:", "hunter2pass", "@example.com"].join("");
	const vars = {
		PORT: { type: "port" },
		MODE: { type: "enum", values: ["a", "b"] },
	};
	const env = { PORT: token, MODE: url };

	it.each(["text", "json", "github"])("is not in the %s report", async (f) => {
		const io = createMemoryIo({
			files: { "/workspace/env.schema.json": JSON.stringify({ vars }) },
			env,
		});
		const code = await main(["check", "--from-process", "--format", f], io);
		expect(code).toBe(1);
		const all = [...io.out, ...io.err].join("");
		expect(all).toContain("PORT");
		expect(all).not.toContain(token);
		expect(all).not.toContain("hunter2pass");
	});

	it("is not in the createEnv error", () => {
		let message = "";
		try {
			createEnv(defineSchema({ PORT: e.port(), MODE: e.enum(["a", "b"]) }), {
				source: env,
			});
		} catch (err) {
			message = String(err);
		}
		expect(message).toContain("PORT");
		expect(message).not.toContain(token);
		expect(message).not.toContain("hunter2pass");
	});

	it("is not in the error of the generated code", async () => {
		const code = generateAccessor(
			compileJsonSchema({ vars }, "env.schema.json"),
		).replace("export const env: Env = loadEnv();", "");
		const dir = await mkdtemp(path.join(os.tmpdir(), "envguard-got-"));
		try {
			const file = path.join(dir, "env.ts");
			await writeFile(file, code, "utf8");
			const { loadEnv } = (await import(pathToFileURL(file).href)) as {
				loadEnv: (source: Record<string, string>) => unknown;
			};
			const message = (source: Record<string, string>): string => {
				try {
					loadEnv(source);
					return "";
				} catch (err) {
					return String(err);
				}
			};
			expect(message(env)).toContain("PORT");
			expect(message(env)).not.toContain(token);
			expect(message(env)).not.toContain("hunter2pass");
			expect(message({ PORT: "80a", MODE: "a" })).toContain("80a");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("pasted text without a name", () => {
	it("does not repeat a connection string", () => {
		const text = ["postgres://admin:", "hunter2pass", "@db/app?a=1"].join("");
		const { diagnostics } = parseDotenv(text);
		expect(diagnostics.map((d) => d.code)).toEqual(["EG006"]);
		expect(JSON.stringify(diagnostics)).not.toContain("hunter2pass");
	});

	it("does not take a line of a key block for a variable", () => {
		const line = fakeToken("base64", 48).replace(/[+/]/g, "x");
		const { entries, diagnostics } = parseDotenv(`${line}=\n`);
		expect(entries).toEqual([]);
		expect(JSON.stringify(diagnostics)).not.toContain(line);
	});

	it.each(["=", "=="])(
		"hides the short last line of a key block (%s)",
		(end) => {
			const line = fakeToken("base64", 64);
			const last = "kX7pQ2vLm9TzRw4bNc8s";
			const { entries, diagnostics } = parseDotenv(
				`${line}\n${line}\n${last}${end}\nPORT=1\n`,
			);
			expect(entries.map((entry) => entry.key)).toEqual(["PORT"]);
			expect(JSON.stringify(diagnostics)).not.toContain(last);
		},
	);

	it("keeps an empty variable with a mixed name", () => {
		const { entries } = parseDotenv("nextAuthSecretV2=\n");
		expect(entries[0]?.key).toBe("nextAuthSecretV2");
	});

	it("keeps ordinary long names", () => {
		const name = "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID_V2";
		expect(parseDotenv(`${name}=1`).entries[0]?.key).toBe(name);
	});
});
