// Urbsetrus — URL layer. Reads the debug/capture flags and round-trips the
// genesis. This is app-level code (it touches location/history), so it lives
// outside src/sim. It depends on sim only for the Genesis type.

import type { Genesis } from "./sim/types";
import {
  ECONOMIES,
  GOVERNMENTS,
  ARCHITECTURES,
  TRANSPORTS,
  HOUSINGS,
} from "./sim/types";
import { DEFAULT_MAP } from "./sim/maps";

/** The default genesis: the strongest curated coast, forces per PROMPT.md. */
export function defaultGenesis(): Genesis {
  return {
    v: 1,
    seed: DEFAULT_MAP.seed,
    growth: 55,
    economy: "balanced",
    government: "municipal",
    architecture: "eclectic",
    nature: 45,
    transport: "transit",
    housing: "mixed",
  };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64[(n >> 18) & 63];
    out += B64[(n >> 12) & 63];
    if (i + 1 < len) out += B64[(n >> 6) & 63];
    if (i + 2 < len) out += B64[n & 63];
  }
  return out;
}

function base64UrlToBytes(s: string): Uint8Array | null {
  // Strip padding, map standard chars back if a caller slipped them in.
  const clean = s.replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  if (clean.length % 4 === 1) return null;
  const lookup = new Int16Array(256).fill(-1);
  for (let i = 0; i < 64; i++) lookup[B64.charCodeAt(i)] = i;
  const out = new Uint8Array((clean.length >> 2) * 3 + [0, 0, 1, 2][clean.length % 4]);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (c > 255 || lookup[c] < 0) return null;
    acc = (acc << 6) | lookup[c];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return out;
}

/** Compact, key-ordered JSON so the same genesis always yields the same string. */
function canonicalGenesis(g: Genesis): string {
  return (
    "{" +
    `"v":${g.v},` +
    `"seed":${g.seed >>> 0},` +
    `"growth":${clampInt(g.growth, 0, 100)},` +
    `"economy":${JSON.stringify(g.economy)},` +
    `"government":${JSON.stringify(g.government)},` +
    `"architecture":${JSON.stringify(g.architecture)},` +
    `"nature":${clampInt(g.nature, 0, 100)},` +
    `"transport":${JSON.stringify(g.transport)},` +
    `"housing":${JSON.stringify(g.housing)}` +
    "}"
  );
}

function clampInt(v: number, lo: number, hi: number): number {
  v = Math.round(v);
  if (Number.isNaN(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function encodeGenesis(g: Genesis): string {
  const json = canonicalGenesis(g);
  return bytesToBase64Url(new TextEncoder().encode(json));
}

function inSet<T extends string>(v: unknown, set: readonly T[]): v is T {
  return typeof v === "string" && (set as readonly string[]).includes(v);
}

/** Parse a genesis string. Returns null on any invalid input, never throws. */
export function decodeGenesis(s: string): Genesis | null {
  const bytes = base64UrlToBytes(s);
  if (!bytes) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  if (o.v !== 1) return null;
  if (typeof o.seed !== "number" || !Number.isInteger(o.seed) || o.seed < 0 || o.seed > 0xffffffff)
    return null;
  if (typeof o.growth !== "number" || o.growth < 0 || o.growth > 100) return null;
  if (typeof o.nature !== "number" || o.nature < 0 || o.nature > 100) return null;
  if (!inSet(o.economy, ECONOMIES)) return null;
  if (!inSet(o.government, GOVERNMENTS)) return null;
  if (!inSet(o.architecture, ARCHITECTURES)) return null;
  if (!inSet(o.transport, TRANSPORTS)) return null;
  if (!inSet(o.housing, HOUSINGS)) return null;
  return {
    v: 1,
    seed: o.seed >>> 0,
    growth: Math.round(o.growth),
    economy: o.economy,
    government: o.government,
    architecture: o.architecture,
    nature: Math.round(o.nature),
    transport: o.transport,
    housing: o.housing,
  };
}

export type Shot = "aerial" | "harbor" | "near" | "skyline";
const SHOTS: Shot[] = ["aerial", "harbor", "near", "skyline"];

export type Flags = {
  g: Genesis | null;
  hasG: boolean;
  at: number | null;
  shot: Shot | null;
  debug: boolean;
};

/** Read the debug/capture flags from a query string (defaults to window.location). */
export function readFlags(search?: string): Flags {
  const q =
    search ??
    (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(q);
  const gStr = params.get("g");
  const flags: Flags = {
    g: null,
    hasG: false,
    at: null,
    shot: null,
    debug: false,
  };
  if (gStr) {
    flags.hasG = true;
    flags.g = decodeGenesis(gStr);
  }
  const atStr = params.get("at");
  if (atStr !== null) {
    const at = Number(atStr);
    if (Number.isFinite(at) && at >= 0) flags.at = Math.floor(at);
  }
  const shotStr = params.get("shot");
  if (shotStr && (SHOTS as string[]).includes(shotStr)) flags.shot = shotStr as Shot;
  flags.debug = params.get("debug") === "1";
  return flags;
}

/**
 * Begin writes the genesis into the URL with replaceState so a refresh returns
 * to the launch panel with those choices filled in, never a half-run.
 * Autoplay is forbidden: this never sets at/shot.
 */
export function writeGenesisToUrl(g: Genesis): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("g", encodeGenesis(g));
  url.searchParams.delete("at");
  url.searchParams.delete("shot");
  url.searchParams.delete("debug");
  window.history.replaceState({}, "", url);
}

export function clearFlags(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("g");
  url.searchParams.delete("at");
  url.searchParams.delete("shot");
  url.searchParams.delete("debug");
  window.history.replaceState({}, "", url);
}
