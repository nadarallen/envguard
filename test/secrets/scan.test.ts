import { describe, expect, it } from "vitest";
import { checkSkippable, scanText } from "../../src/secrets/scan.ts";
import { fakeSecretForPattern, fakeToken } from "../helpers/fake-secrets.ts";

describe("scan", () => {
	it("flags a known pattern in an example file as EG023", () => {
		const secret = fakeSecretForPattern("github-pat");
		const diags = scanText(`GITHUB_TOKEN=${secret}\n`, {
			file: ".env.example",
			mode: "example",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG023");
		expect(diags[0]?.severity).toBe("error");
		expect(diags[0]?.key).toBe("GITHUB_TOKEN");
		expect(diags[0]?.file).toBe(".env.example");
		expect(diags[0]?.line).toBe(1);
	});

	it("flags a high-entropy value in an example file as EG023", () => {
		const secret = fakeToken("base64", 32);
		const diags = scanText(`API_SECRET=${secret}\n`, {
			file: ".env.example",
			mode: "example",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG023");
		expect(diags[0]?.severity).toBe("error");
		expect(diags[0]?.key).toBe("API_SECRET");
	});

	it("ignores placeholders in example files", () => {
		const content = [
			"A=changeme",
			"B=<your-token>",
			"C=your-api-key",
			["D=$", "{OTHER_VAR}"].join(""),
			"E=xxxx",
			"F=",
		].join("\n");
		const diags = scanText(content, {
			file: ".env.example",
			mode: "example",
		});
		expect(diags).toEqual([]);
	});

	it("respects envguard-allow comments", () => {
		const secret = fakeSecretForPattern("aws-access-key");
		const diags = scanText(`AWS_KEY=${secret} # envguard-allow\n`, {
			file: ".env",
			mode: "env",
		});
		expect(diags).toEqual([]);
	});

	it("generic mode only checks secret-ish assignments", () => {
		const secret = fakeSecretForPattern("github-pat");
		const content = [`API_KEY=${secret}`, `README_TEXT=${secret}`].join("\n");
		const diags = scanText(content, {
			file: "config.txt",
			mode: "generic",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG020");
		expect(diags[0]?.key).toBe("API_KEY");
		expect(diags[0]?.line).toBe(1);
	});

	it("generic mode reads yaml-style key: value lines", () => {
		const secret = fakeSecretForPattern("stripe-secret-key");
		const diags = scanText(`stripe_key: "${secret}",\n`, {
			file: "config.yml",
			mode: "generic",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG020");
		expect(diags[0]?.key).toBe("stripe_key");
	});

	it("findings never include the secret value", () => {
		const secret = fakeSecretForPattern("anthropic-api-key");
		const diags = scanText(`ANTHROPIC_API_KEY=${secret}\n`, {
			file: ".env",
			mode: "env",
		});
		expect(diags).toHaveLength(1);
		const serialized = JSON.stringify(diags);
		expect(serialized).not.toContain(secret);
		for (let i = 0; i <= secret.length - 8; i++) {
			expect(serialized).not.toContain(secret.slice(i, i + 8));
		}
	});

	it("skips binary files containing NUL bytes", () => {
		const secret = fakeSecretForPattern("github-pat");
		const text = `API_KEY=${secret}\0binary`;
		expect(checkSkippable(text)).toBe("binary");
		expect(scanText(text, { file: "bin.dat", mode: "generic" })).toEqual([]);
	});

	it("skips files larger than 1 MiB with a typed notice", () => {
		const text = "a".repeat(1024 * 1024 + 1);
		expect(checkSkippable(text)).toBe("too-large");
		expect(scanText(text, { file: "big.txt", mode: "generic" })).toEqual([]);
	});

	it("env mode reports EG020 for known patterns and EG021 for high entropy", () => {
		const patternSecret = fakeSecretForPattern("google-api-key");
		const entropySecret = [
			"aB3cD4eF5gH6i",
			"J7kL8mN9oP0qR",
			"1sT2uV3wX4yZ5",
		].join("");
		const diags = scanText(`GKEY=${patternSecret}\nENT=${entropySecret}\n`, {
			file: ".env",
			mode: "env",
		});
		expect(diags).toHaveLength(2);
		expect(diags[0]?.code).toBe("EG020");
		expect(diags[0]?.severity).toBe("error");
		expect(diags[1]?.code).toBe("EG021");
		expect(diags[1]?.severity).toBe("warning");
	});

	it("detects private key blocks in generic mode without a key name", () => {
		const pk = ["-----BEGIN ", "RSA PRIVATE KEY-----"].join("");
		const diags = scanText(`${pk}\n`, {
			file: "key.pem",
			mode: "generic",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG020");
		expect(diags[0]?.key).toBeUndefined();
	});

	it("checks unparsed lines in env mode for known patterns", () => {
		const secret = fakeSecretForPattern("slack-token");
		const diags = scanText(`# comment with ${secret}\n`, {
			file: ".env",
			mode: "env",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG020");
		expect(diags[0]?.line).toBe(1);
	});

	it("ignores envguard-allow inside a quoted value in env and generic modes", () => {
		const secret = fakeSecretForPattern("google-api-key");
		const envDiags = scanText(`API_KEY="${secret} envguard-allow"\n`, {
			file: ".env",
			mode: "env",
		});
		expect(envDiags).toHaveLength(1);

		const genDiags = scanText(`API_KEY: "${secret} envguard-allow"\n`, {
			file: "app.yml",
			mode: "generic",
		});
		expect(genDiags).toHaveLength(1);
	});

	it("allows envguard-allow in real comments in generic mode", () => {
		const secret = fakeSecretForPattern("google-api-key");
		const content = [
			`A_KEY="${secret}" # envguard-allow`,
			`B_KEY="${secret}" // envguard-allow`,
			`C_KEY="${secret}" /* envguard-allow */`,
			`D_KEY="${secret}" <!-- envguard-allow -->`,
		].join("\n");
		expect(scanText(content, { file: "app.txt", mode: "generic" })).toEqual([]);
	});

	it("strips trailing comments from quoted and unquoted values in generic mode", () => {
		const entropySecret = [
			"aB3cD4eF5gH6i",
			"J7kL8mN9oP0qR",
			"1sT2uV3wX4yZ5",
		].join("");
		const diags = scanText(`API_KEY: "${entropySecret}" # prod\n`, {
			file: "config.yml",
			mode: "generic",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG021");

		const jsonDiags = scanText(`{ "apiKey": "${entropySecret}", "x": 1 }\n`, {
			file: "config.json",
			mode: "generic",
		});
		expect(jsonDiags).toHaveLength(1);
		expect(jsonDiags[0]?.key).toBe("apiKey");
	});

	it("splits CR, LF, and CRLF line breaks consistently", () => {
		const secret = fakeSecretForPattern("google-api-key");
		const diags = scanText(`A=1\rAPI_KEY=${secret}\r\nB=2`, {
			file: "app.txt",
			mode: "generic",
		});
		expect(diags).toHaveLength(1);
		expect(diags[0]?.line).toBe(2);
	});

	it("reports a multiline quoted private key once at its starting line", () => {
		const pk = ["-----BEGIN ", "RSA PRIVATE KEY-----"].join("");
		const content = `KEY="line1\n${pk}\nline3"\n`;
		const diags = scanText(content, { file: ".env", mode: "env" });
		expect(diags).toHaveLength(1);
		expect(diags[0]?.line).toBe(1);
	});
});
