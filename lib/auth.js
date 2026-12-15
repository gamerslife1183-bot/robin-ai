// Login for when Robin runs on a server. Locally (no ROBIN_PASSWORD, no PUBLIC_URL) everything stays open as before.
//  ROBIN_PASSWORD   - password for the web app (required once PUBLIC_URL is set)
//  PUBLIC_URL       - e.g. https://robin.example.com (used for links, cookie security and allowed origins)
//  ROBIN_MCP_TOKEN  - optional fixed token for the /mcp connector (otherwise one is generated and kept in data/secret.json)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "./store.js";

const PASSWORD = process.env.ROBIN_PASSWORD || "";
export const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/+$/, "");
export const AUTH_ON = Boolean(PASSWORD);
if (PUBLIC_URL && !AUTH_ON) {
  console.error("\n  Refusing to start: PUBLIC_URL is set but ROBIN_PASSWORD is empty. Anyone could use your API keys.\n");
  process.exit(1);
}

// Long-lived random secrets, created on first run.
const SECRET_FILE = path.join(DATA_DIR, "secret.json");
const secrets = (() => {
  try {
    return JSON.parse(fs.readFileSync(SECRET_FILE, "utf8"));
  } catch {
    const s = { session: crypto.randomBytes(32).toString("hex"), mcp: `rbn_${crypto.randomBytes(24).toString("base64url")}` };
    fs.writeFileSync(SECRET_FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
    return s;
  }
})();
export const MCP_TOKEN = process.env.ROBIN_MCP_TOKEN || secrets.mcp;

const COOKIE = "robin_s";
const MAX_AGE = 30 * 24 * 3600; // 30 days
const sign = (v) => crypto.createHmac("sha256", secrets.session).update(v).digest("base64url");
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
}
export function loggedIn(req) {
  if (!AUTH_ON) return true;
  const v = cookies(req)[COOKIE];
  if (!v) return false;
  const [exp, sig] = v.split(".");
  return Number(exp) > Date.now() / 1000 && same(sig, sign(exp));
}
function sessionCookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${PUBLIC_URL.startsWith("https") ? "; Secure" : ""}`;
}

// Simple brute-force guard: 8 wrong tries per IP per 15 minutes.
const tries = new Map();
const clientIp = (req) => (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
export function login(req, password) {
  const ip = clientIp(req);
  const now = Date.now();
  const t = (tries.get(ip) || []).filter((x) => now - x < 15 * 60 * 1000);
  if (t.length >= 8) return { ok: false, status: 429, error: "Too many attempts. Wait 15 minutes." };
  if (!AUTH_ON || !same(crypto.createHash("sha256").update(String(password || "")).digest("hex"), crypto.createHash("sha256").update(PASSWORD).digest("hex"))) {
    t.push(now);
    tries.set(ip, t);
    return { ok: false, status: 401, error: "Wrong password" };
  }
  tries.delete(ip);
  const exp = String(Math.floor(now / 1000) + MAX_AGE);
  return { ok: true, cookie: sessionCookie(`${exp}.${sign(exp)}`, MAX_AGE) };
}
export const logoutCookie = () => sessionCookie("", 0);

// /mcp and /media links handed to Claude: bearer header or ?key=
export function tokenOk(req, url) {
  if (!AUTH_ON) return true;
  const h = req.headers.authorization || "";
  const given = h.startsWith("Bearer ") ? h.slice(7).trim() : url.searchParams.get("key") || "";
  return given && same(given, MCP_TOKEN);
}

// The online interface (GitHub Pages) may drive Robin on this PC. Local mode only; change or clear with ROBIN_ALLOWED_ORIGINS.
export const HOSTED_ORIGINS = AUTH_ON
  ? []
  : (process.env.ROBIN_ALLOWED_ORIGINS ?? "https://gamerslife1183-bot.github.io").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);

// CORS headers for the online interface; returns true when it answered a preflight.
export function cors(req, res) {
  const o = req.headers.origin;
  if (!o || !HOSTED_ORIGINS.includes(o)) return false;
  res.setHeader("Access-Control-Allow-Origin", o);
  res.setHeader("Vary", "Origin");
  if (req.method !== "OPTIONS") return false;
  res.writeHead(204, {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization",
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Max-Age": "600",
  });
  res.end();
  return true;
}

// Origins allowed to call the API/MCP from a browser.
export function originOk(req) {
  const o = req.headers.origin;
  if (!o) return true;
  if (HOSTED_ORIGINS.includes(o)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;
  if (PUBLIC_URL && o === new URL(PUBLIC_URL).origin) return true;
  return o === `http://${req.headers.host}` || o === `https://${req.headers.host}`;
}

export const LOGIN_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · Robin.ai</title><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet"><link rel="icon" href="/logo.svg" type="image/svg+xml">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1b1b1e;color:#f4f4f5;font-family:Inter,"Segoe UI",system-ui,sans-serif;font-size:14px;font-style:normal}
.box{width:min(380px,92vw);background:#212124;border-radius:18px;padding:34px 30px;box-shadow:inset 0 0 0 1px #333338}
.box img{display:block;margin:0 auto 18px}h1{font-family:"Plus Jakarta Sans",Inter,sans-serif;font-weight:800;font-size:24px;text-align:center;margin:0 0 6px;letter-spacing:-.01em}p{color:#a7a7af;text-align:center;margin:0 0 24px}
input{width:100%;background:#1a1a1d;border:0;border-radius:11px;padding:13px 14px;color:#f4f4f5;font-family:inherit;font-size:14px;box-shadow:inset 0 0 0 1px #333338;outline:none}
input:focus{box-shadow:inset 0 0 0 1px #6b6b73,0 0 0 3px rgba(255,255,255,.06)}button{margin-top:12px;width:100%;padding:13px;border:0;border-radius:11px;background:#f4f4f5;color:#18181b;font-family:inherit;font-weight:600;font-size:15px;cursor:pointer}
.err{color:#ff8b96;text-align:center;min-height:20px;margin-top:12px;font-size:13px}
</style></head><body><form class="box" id="f"><img src="/logo.svg" width="56" height="56" alt=""><h1>Robin.ai</h1><p>Enter your password to continue</p>
<input id="pw" type="password" placeholder="Password" autocomplete="current-password" autofocus><button>Sign in</button><div class="err" id="err"></div></form>
<script>document.getElementById("f").onsubmit=async(e)=>{e.preventDefault();const r=await fetch("/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:document.getElementById("pw").value})});const d=await r.json().catch(()=>({}));if(r.ok)location.href="/";else document.getElementById("err").textContent=d.error||"Sign-in failed";};</script></body></html>`;
