import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { resolveApiBase } from "./src/genomelab/config.ts";

function securityHeaders(api: string): Plugin {
  return {
    name: "production-security-headers",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' ${api}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'
` });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // Every build is deployable: production must never default to loopback.
  const api = command === "build" ? resolveApiBase(env.VITE_GENOMELAB_API_URL, true) : "";
  return {
    plugins: [react(), ...(command === "build" ? [securityHeaders(api)] : [])],
    base: "./",
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      restoreMocks: true,
    },
  };
});
