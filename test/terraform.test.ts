import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { detectDrift, type EnvContract } from "../src/index.js";

const CLI_PATH = resolve("dist/cli.js");

const contract: EnvContract = {
  schemaVersion: 1,
  variables: {
    TF_VAR_region: { type: "string", required: true, description: 'Choose a ${region} from a "list"\ncarefully.' },
    TF_VAR_replicas: { type: "integer", default: 2 },
    TF_VAR_enabled: { type: "boolean", default: false },
    TF_VAR_api_key: { type: "string", required: true, secret: true, default: "do-not-export-this-secret" },
    TF_VAR_optional: { type: "url" },
    APP_PORT: { type: "port", default: 3000 },
  },
};

describe("Terraform drift and code generation", () => {
  it("finds missing and stale TF_VAR entries, case-sensitively, without scanning comments, nested blocks or modules", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotpact-tf-drift-"));
    try {
      writeFileSync(join(dir, "main.tf"), [
        'variable "region" {}',
        'variable "replicas" { type = number }',
        'variable "missing" {}',
        'variable "REGION" {}',
        '# variable "ignored" {}',
        '// variable "ignored_again" {}',
        '/*',
        'variable "ignored_block" {}',
        '*/',
        'locals {',
        '  text = <<-EOT',
        '    variable "ignored_heredoc" {}',
        '  EOT',
        '  quote = "variable \\"ignored_string\\" {}"',
        '  nested = "${replace("example", "x", "{")}"',
        '  variable "ignored_nested" {}',
        '}',
        'variable "enabled" {}',
      ].join("\n"));
      writeFileSync(join(dir, "override.tf"), 'variable "missing" {}\nvariable "api_key" {}\n');
      mkdirSync(join(dir, "modules"));
      writeFileSync(join(dir, "modules", "variables.tf"), 'variable "ignored_child_module" {}');
      mkdirSync(join(dir, ".terraform"));
      writeFileSync(join(dir, ".terraform", "variables.tf"), 'variable "ignored_cache" {}');
      writeFileSync(join(dir, "index.ts"), "process.env.APP_PORT;\n");
      const report = detectDrift(contract, dir);
      assert.deepEqual(report.issues.filter(i => i.target === "terraform").map(i => [i.kind, i.variable]), [
        ["undeclared", "TF_VAR_missing"],
        ["undeclared", "TF_VAR_REGION"],
        ["unused", "TF_VAR_optional"],
      ]);
      assert.equal(report.issues.some(i => i.target === "code" && i.variable.startsWith("TF_VAR_")), false);
      assert.equal(detectDrift(contract, dir, { checkUnused: false }).issues.some(i => i.kind === "unused"), false);
      writeFileSync(join(dir, "env.pact.json"), JSON.stringify(contract));
      const result = spawnSync(process.execPath, [CLI_PATH, "drift", "--json"], { cwd: dir, encoding: "utf8" });
      assert.equal(result.status, 1);
      assert.deepEqual(JSON.parse(result.stdout).issues, report.issues);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves projects without Terraform files unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotpact-no-tf-"));
    try {
      const report = detectDrift(contract, dir);
      assert.equal(report.clean, true);
      assert.equal(report.issues.some(i => i.target === "terraform"), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("generates a typed variables.tf through the CLI, does not embed secrets or include unrelated variables, and detects its declaration names", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotpact-tf-cli-"));
    try {
      writeFileSync(join(dir, "env.pact.json"), JSON.stringify(contract));
      const result = spawnSync(process.execPath, [CLI_PATH, "generate", "--tf", "variables.tf"], {
        cwd: dir, encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /variables\.tf/);
      const hcl = readFileSync(join(dir, "variables.tf"), "utf8");
      assert.match(hcl, /variable "region" \{\s+type\s+= string/);
      assert.match(hcl, /Choose a \$\$\{region\} from a \\"list\\"\\ncarefully\./);
      assert.match(hcl, /variable "replicas" \{\s+type\s+= number\s+default\s+= 2/);
      assert.match(hcl, /variable "enabled" \{\s+type\s+= bool\s+default\s+= false/);
      assert.match(hcl, /variable "api_key" \{\s+type\s+= string\s+sensitive\s+= true/);
      assert.match(hcl, /variable "optional" \{\s+type\s+= string\s+default\s+= null/);
      assert.doesNotMatch(hcl, /do-not-export-this-secret|APP_PORT|TF_VAR_region/);
      assert.equal(detectDrift(contract, dir).clean, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects malformed TF_VAR names and a missing --tf path before writing outputs", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotpact-invalid-tf-"));
    try {
      writeFileSync(join(dir, "env.pact.json"), JSON.stringify({ schemaVersion: 1, variables: {
        "TF_VAR_bad-name": { type: "string" },
      } }));
      const invalid = spawnSync(process.execPath, [CLI_PATH, "generate", "--tf", "variables.tf"], { cwd: dir, encoding: "utf8" });
      assert.equal(invalid.status, 1);
      assert.match(invalid.stderr, /Invalid Terraform input variable name/);
      const missing = spawnSync(process.execPath, [CLI_PATH, "generate", "--tf"], { cwd: dir, encoding: "utf8" });
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /requires an output file path/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
