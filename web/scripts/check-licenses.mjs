import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const runtime = Object.entries(lock.packages).filter(
  ([path, entry]) => path && !entry.dev && !entry.link,
);
const blocks = [];
for (const [path, entry] of runtime.sort(([a], [b]) => a.localeCompare(b))) {
  const folder = resolve(path);
  const info = JSON.parse(
    readFileSync(resolve(folder, "package.json"), "utf8"),
  );
  const licenseFiles = readdirSync(folder).filter((name) =>
    /^licen[cs]e(?:\.(?:txt|md))?$/i.test(name),
  );
  if (!licenseFiles.length)
    throw new Error(`Runtime license text missing for ${info.name}`);
  blocks.push(
    `${info.name} ${entry.version}\nDeclared package license: ${info.license}\n\n` +
      licenseFiles
        .sort()
        .map((name) =>
          readFileSync(resolve(folder, name), "utf8").replace(/\r\n/g, "\n"),
        )
        .join("\n"),
  );
}
const notice =
  "BioEval Studio v0.1 — third-party notices\n\nThese notices retain the licenses and copyright statements of bundled dependencies and fonts. They do not assign a software license to AgroGenome-Eval.\n\n" +
  blocks.join(
    "\n\n============================================================\n\n",
  );
const target = "public/THIRD_PARTY_NOTICES.txt";
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8").replace(/\r\n/g, "\n") !== notice)
    throw new Error(
      "Runtime/font notices differ from the pinned dependencies. Run npm run licenses:sync and review changes.",
    );
  console.log(
    `Verified full notices for ${runtime.length} runtime dependencies, including both bundled fonts.`,
  );
} else {
  writeFileSync(target, notice);
  console.log(
    `Wrote existing license text for ${runtime.length} runtime dependencies.`,
  );
}
