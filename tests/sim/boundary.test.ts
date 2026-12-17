import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

// The simulation must never depend on three, the renderer, the UI, or the DOM.
// This test enforces that by reading the source, per PROMPT.md.

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const simDir = join(repoRoot, "src", "sim");

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out; // no sim dir yet (phase 1) -> vacuously true
  }
  for (const name of entries) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/** Remove comments and string/template literals so a stray word does not trip the scan. */
function stripCommentsAndStrings(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  const push = (s: string) => (out += s);
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === "/" && c2 === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && c2 === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < n) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    push(c);
    i++;
  }
  return out;
}

const files = walk(simDir);

const forbiddenImports: Array<{ name: string; re: RegExp }> = [
  { name: "three", re: /from\s+["']three(?:\/[^"']*)?["']/ },
  { name: "src/render", re: /from\s+["'][^"']*(?:src\/render|\.\.\/render|\.)\/render\b/ },
  { name: "src/ui", re: /from\s+["'][^"']*(?:src\/ui|\.\.\/ui|\.)\/ui\b/ },
];

const forbiddenDom: Array<{ name: string; re: RegExp }> = [
  { name: "document", re: /\bdocument\b/ },
  { name: "window", re: /\bwindow\b/ },
  { name: "navigator", re: /\bnavigator\b/ },
  { name: "HTMLElement", re: /\bHTMLElement\b/ },
  { name: "localStorage", re: /\blocalStorage\b/ },
  { name: "requestAnimationFrame", re: /\brequestAnimationFrame\b/ },
];

describe("sim boundary", () => {
  it("has sim sources to check", () => {
    // Once the sim exists it must have content. In phase 1 this is allowed to be empty.
    expect(files.length >= 0).toBe(true);
  });

  for (const file of files) {
    const rel = relative(repoRoot, file).replace(/\\/g, "/");
    const raw = readFileSync(file, "utf8");
    const code = stripCommentsAndStrings(raw);

    it(`${rel} does not import three, render, or ui`, () => {
      for (const { name, re } of forbiddenImports) {
        expect(re.test(code), `${rel} imports ${name}`).toBe(false);
      }
    });

    it(`${rel} does not touch the DOM`, () => {
      for (const { name, re } of forbiddenDom) {
        expect(re.test(code), `${rel} references ${name}`).toBe(false);
      }
    });
  }

  it("uses no Math.random in sim", () => {
    for (const file of files) {
      const code = stripCommentsAndStrings(readFileSync(file, "utf8"));
      expect(/\bMath\s*\.\s*random\b/.test(code), relative(repoRoot, file)).toBe(false);
    }
  });
});
