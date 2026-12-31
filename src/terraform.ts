import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Use names that can be represented both in HCL and in portable .env files.
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PREFIX = "TF_VAR_";

export function terraformVariableName(envName: string): string | undefined {
  if (!envName.startsWith(PREFIX)) return undefined;
  const name = envName.slice(PREFIX.length);
  return NAME.test(name) ? name : undefined;
}

// A quoted HCL template can contain interpolation expressions with their
// own quoted strings and braces. Skip those expressions as part of the
// string so that they cannot affect the declaration block depth.
function quotedEnd(source: string, start: number): number {
  const contexts: Array<"quoted" | "expression"> = ["quoted"];
  let cursor = start + 1;
  while (cursor < source.length && contexts.length > 0) {
    const character = source[cursor]!;
    const context = contexts.at(-1);
    if (context === "quoted") {
      if (character === "\\") {
        cursor += 2;
        continue;
      }
      if (source.startsWith("$${", cursor) || source.startsWith("%%{", cursor)) {
        cursor += 3;
        continue;
      }
      if (source.startsWith("${", cursor) || source.startsWith("%{", cursor)) {
        contexts.push("expression");
        cursor += 2;
        continue;
      }
      if (character === '"') contexts.pop();
    } else {
      // Comments within an interpolation expression may also contain braces.
      if (character === "#" || source.startsWith("//", cursor)) {
        const end = source.indexOf("\n", cursor);
        cursor = end === -1 ? source.length : end;
        continue;
      }
      if (source.startsWith("/*", cursor)) {
        const end = source.indexOf("*/", cursor + 2);
        cursor = end === -1 ? source.length : end + 2;
        continue;
      }
      if (character === "{") contexts.push("expression");
      else if (character === "}") contexts.pop();
      else if (character === '"') contexts.push("quoted");
    }
    cursor += 1;
  }
  return Math.min(cursor, source.length);
}

// Tokenize just enough native HCL to find top-level variable blocks. Ignore
// comments, quoted strings, and heredocs instead of matching inside their text.
// This is a declaration inventory, not a full HCL parser or evaluator.
function* tokens(source: string): Generator<string> {
  const re = /#[^\r\n]*|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|<<(-?)([A-Za-z_][A-Za-z0-9_-]*)[ \t]*\r?\n|"|[A-Za-z_][A-Za-z0-9_-]*|\S/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const token = match[0];
    if (token.startsWith("#") || token.startsWith("//") || token.startsWith("/*")) continue;
    if (match[2]) {
      // Skip literal heredoc contents, including any braces or pseudo-blocks.
      const delimiter = match[2];
      const indented = match[1] === "-";
      let cursor = re.lastIndex;
      while (cursor < source.length) {
        const end = source.indexOf("\n", cursor);
        const line = source.slice(cursor, end === -1 ? source.length : end).replace(/\r$/, "");
        cursor = end === -1 ? source.length : end + 1;
        if ((indented ? line.trimStart() : line) === delimiter) break;
      }
      re.lastIndex = cursor;
      continue;
    }
    if (token === '"') {
      const end = quotedEnd(source, match.index);
      yield source.slice(match.index, end);
      re.lastIndex = end;
    } else {
      yield token;
    }
  }
}

function variableNames(source: string): Set<string> {
  const names = new Set<string>();
  let depth = 0;
  const header: string[] = [];
  for (const token of tokens(source)) {
    if (depth === 0) {
      if (token === "{") {
        if (header.length === 2 && header[0] === "variable") {
          const label = header[1]!;
          const name = label.startsWith('"') ? label.slice(1, -1) : label;
          if (NAME.test(name)) names.add(name);
        }
        header.length = 0;
      } else {
        header.push(token);
      }
    }
    if (token === "{") depth += 1;
    else if (token === "}") depth = Math.max(0, depth - 1);
  }
  return names;
}

/** Native .tf files in the selected module, not its child modules or caches. */
export function scanTerraformInputs(projectDir: string): { files: string[]; references: Map<string, string> } {
  const files: string[] = [];
  const references = new Map<string, string>();
  if (!existsSync(projectDir)) return { files, references };
  for (const entry of readdirSync(projectDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith(".tf")) continue;
    files.push(entry.name);
    for (const name of variableNames(readFileSync(join(projectDir, entry.name), "utf8"))) {
      const key = PREFIX + name;
      if (!references.has(key)) references.set(key, entry.name);
    }
  }
  return { files, references };
}
