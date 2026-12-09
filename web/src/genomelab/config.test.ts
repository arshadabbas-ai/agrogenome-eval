import { describe, expect, it } from "vitest";
import { resolveApiBase } from "./config";

describe("deployment configuration", () => {
  it("preserves the localhost development default", () => {
    expect(resolveApiBase(undefined, false)).toBe("http://127.0.0.1:8000");
  });
  it("accepts an explicitly configured HTTPS production API origin", () => {
    expect(resolveApiBase("https://api.genomelab.example", true)).toBe("https://api.genomelab.example");
  });
  it.each([undefined, "", "http://api.genomelab.example", "http://127.0.0.1:8000",
    "https://localhost", "https://127.0.0.1", "https://user:secret@api.genomelab.example",
    "https://api.genomelab.example/path", "https://api.genomelab.example?secret=x",
    "https://api.genomelab.example#fragment", "https://api.genomelab.example:8443", "not-a-url",
    " https://api.genomelab.example", "https://*.genomelab.example"])("rejects unsafe or missing production setting %s", (value) => {
      expect(() => resolveApiBase(value, true)).toThrow();
    });
});
