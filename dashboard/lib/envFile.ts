import fs from "fs";
import path from "path";

export function parseEnvContent(content: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const line = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trim()
      : trimmed;

    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eqIdx + 1).trim();
    if (value.startsWith('"')) {
      const endQuote = value.indexOf('"', 1);
      if (endQuote !== -1) {
        value = value
          .slice(1, endQuote)
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\"/g, '"');
      }
    } else if (value.startsWith("'")) {
      const endQuote = value.indexOf("'", 1);
      if (endQuote !== -1) {
        value = value.slice(1, endQuote);
      }
    } else {
      const commentIdx = value.search(/\s+#/);
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    vars[key] = value;
  }
  return vars;
}

export function loadEnvLocal(cwd = process.cwd()): Record<string, string> {
  const envPath = path.resolve(cwd, ".env.local");
  if (!fs.existsSync(envPath)) return {};
  return parseEnvContent(fs.readFileSync(envPath, "utf-8"));
}
