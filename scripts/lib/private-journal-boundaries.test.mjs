import { readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile);
const options = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root).options;
const fromRoot = (path) => relative(root, path).replaceAll("\\", "/");
const sourceFiles = (path) =>
  readdirSync(join(root, path))
    .filter((name) => /(?<!\.test)\.tsx?$/.test(name))
    .map((name) => `${path}/${name}`);

function walkDependencies(entries, visit) {
  const pending = entries.map((entry) => [entry, [entry]]);
  const seen = new Set();
  while (pending.length) {
    const [file, chain] = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const path = join(root, file);
    const source = readFileSync(path, "utf8");
    visit(file, source, chain);
    for (const { fileName: name } of ts.preProcessFile(source, true, true).importedFiles) {
      if (!name.startsWith(".") && !name.startsWith("@/")) continue;
      if (/\.(?:css|png|jpe?g|svg|webp|woff2?)(?:\?.*)?$/.test(name)) continue;
      const { resolvedModule } = ts.resolveModuleName(name, path, options, ts.sys);
      if (!resolvedModule) throw new Error(`Unresolved local dependency ${name} in ${file}`);
      const next = fromRoot(resolvedModule.resolvedFileName);
      if (isAbsolute(next) || next.startsWith("../") || next.includes("node_modules/")) continue;
      pending.push([next, [...chain, next]]);
    }
  }
}

const aiHandlers = [
  ...sourceFiles("src/routes/api/ai"),
  "src/routes/api/chef.ts",
  ...[
    "analyze-wine",
    "ask-winesnap",
    "extract-preference-signals",
    "restaurant-match",
    "taste-suggestions",
    "wine-suggestions",
  ].map((name) => `supabase/functions/${name}/index.ts`),
];
const ordinaryEntries = [
  ...aiHandlers,
  "src/lib/analytics.ts",
  "src/lib/dataExport.ts",
  "src/lib/privacyExport.ts",
  "src/lib/recommendationEvents.ts",
  "src/routes/api/privacy/privacy-export.ts",
  "src/routes/w.$shareId.tsx",
  "supabase/functions/privacy-export/index.ts",
];

describe("DEV-11 private data source boundary", () => {
  it("keeps ordinary AI, analytics, shared wines and export independent of the private journal", () => {
    const violations = [];
    walkDependencies(ordinaryEntries, (file, source, chain) => {
      if (file.toLowerCase().startsWith("src/features/private-journal/"))
        violations.push(chain.join(" -> "));
      const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
      function check(node) {
        if (
          (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
          /(\/api\/dev11\/|winesnap_dev11_(?:data|control)\b)/i.test(node.text)
        )
          violations.push(`${chain.join(" -> ")}: references private journal transport or storage`);
        ts.forEachChild(node, check);
      }
      check(tree);
    });
    expect(violations).toEqual([]);
  });

  it("keeps the journal and staged host independent of provider, telemetry and recommendation code", () => {
    const violations = [];
    walkDependencies(
      [...sourceFiles("src/features/private-journal"), "scripts/owned-native-journal-host.ts"],
      (file, _source, chain) => {
        if (
          /^(?:src\/routes\/api\/(?:ai\/|chef\.ts)|src\/lib\/(?:analytics|recommendationEvents|aiTransport|localAi\.server|ownedTextAi\.server|chef\.server)\.ts$|supabase\/functions\/_shared\/(?:aiClient|aiObservation|aiRuntime)\.ts$)/i.test(
            file,
          ) ||
          aiHandlers.includes(file)
        )
          violations.push(chain.join(" -> "));
      },
    );
    expect(violations).toEqual([]);
  });
});
