// Accounts for Robin.ai: email + password, Sign in with Google, owner / admin / member roles.
//
// Everything is kept in data/users.json (users, hashed session tokens, invites, sign-in settings).
// Passwords are hashed with scrypt; session tokens are random and stored only as SHA-256 hashes.
//
// Environment (all optional):
//  PUBLIC_URL        - e.g. https://robin.example.com when Robin runs on a server ("server mode")
//  HOST              - anything other than 127.0.0.1 / localhost also means server mode
//  GOOGLE_CLIENT_ID  - OAuth client ID for Sign in with Google (can also be set in the app)
//  ROBIN_SETUP_CODE  - code needed to create the first account in server mode (otherwise one is generated
//                      and printed in the server log). ROBIN_PASSWORD from older versions works too.
//  ROBIN_MCP_TOKEN   - fixed token for the /mcp connector (otherwise generated and kept in data/secret.json)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "./store.js";

export const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/+$/, "");
const HOST = process.env.HOST || "127.0.0.1";
export const SERVER_MODE = Boolean(PUBLIC_URL) || !/^(127\.\d+\.\d+\.\d+|localhost|::1)$/.test(HOST);
const ROLES = ["owner", "admin", "member"];

// ---------- secrets ----------
const SECRET_FILE = path.join(DATA_DIR, "secret.json");
const secrets = (() => {
  let s = {};
  try {
    s = JSON.parse(fs.readFileSync(SECRET_FILE, "utf8"));
  } catch {}
  let changed = false;
  const need = (k, make) => {
    if (!s[k]) (s[k] = make()), (changed = true);
  };
  need("session", () => crypto.randomBytes(32).toString("hex"));
  need("mcp", () => `rbn_${crypto.randomBytes(24).toString("base64url")}`);
  need("setup", () => `${crypto.randomBytes(3).toString("hex")}-${crypto.randomBytes(3).toString("hex")}`.toUpperCase());
  if (changed) fs.writeFileSync(SECRET_FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
  return s;
})();
export const MCP_TOKEN = process.env.ROBIN_MCP_TOKEN || secrets.mcp;
export const SETUP_CODE = process.env.ROBIN_SETUP_CODE || process.env.ROBIN_PASSWORD || secrets.setup;

// ---------- storage ----------
const FILE = path.join(DATA_DIR, "users.json");
const DEFAULT_SETTINGS = { join: "invite", domain: "", googleClientId: "", requireLocal: true }; // googleMode: see googleMode()
// Robin's shared Google sign-in client. Google only accepts it from http://localhost:4477,
// http://127.0.0.1:4477 and the online page, so it is used only for a local Robin on port 4477.
// A Client ID is public (it is not a secret). Owners can switch to their own ID or turn Google off.
const BUILTIN_GOOGLE_CLIENT_ID = "563813654539-jnml9daiuq10e3fraoeh51pjjd7hq60u.apps.googleusercontent.com";
const builtinGoogleOk = () => !SERVER_MODE && (Number(process.env.PORT) || 4477) === 4477;
const mtime = () => {
  try {
    return fs.statSync(FILE).mtimeMs;
  } catch {
    return 0;
  }
};
let loadedAt = 0;
function load() {
  loadedAt = mtime();
  try {
    const d = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return { users: d.users || [], sessions: d.sessions || [], invites: d.invites || [], settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) } };
  } catch {
    return { users: [], sessions: [], invites: [], settings: { ...DEFAULT_SETTINGS } };
  }
}
let db = load();
// Pick up changes made outside the server (npm run reset-password).
const fresh = () => {
  if (mtime() !== loadedAt) db = load();
};
function save() {
  const now = Date.now();
  db.sessions = db.sessions.filter((s) => s.exp > now);
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  loadedAt = mtime();
}

function googleMode() {
  const st = db.settings;
  if (["builtin", "custom", "off"].includes(st.googleMode)) return st.googleMode;
  // older data: an ID that isn't the built-in one means the owner set up their own
  return st.googleClientId && st.googleClientId !== BUILTIN_GOOGLE_CLIENT_ID ? "custom" : "builtin";
}
const clientId = () => {
  if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID;
  const mode = googleMode();
  if (mode === "custom") return db.settings.googleClientId || "";
  if (mode === "builtin" && builtinGoogleOk()) return BUILTIN_GOOGLE_CLIENT_ID;
  return "";
};
// On a server sign-in is always on. On this PC the owner may turn it off (then everyone is treated as the owner).
export const loginRequired = () => SERVER_MODE || db.settings.requireLocal !== false;
const needsSetup = () => !db.users.length;
const normEmail = (e) => String(e || "").trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
const isAdmin = (u) => u && (u.role === "owner" || u.role === "admin");

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    picture: u.picture || "",
    role: u.role,
    google: Boolean(u.googleSub),
    password: Boolean(u.passwordHash),
    mustChange: Boolean(u.mustChange),
    disabled: Boolean(u.disabled),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

// ---------- passwords (scrypt) ----------
const SCRYPT = { N: 16384, r: 8, p: 1 };
const scrypt = (pw, salt) => new Promise((ok, bad) => crypto.scrypt(String(pw), salt, 64, { ...SCRYPT, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? bad(e) : ok(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${(await scrypt(pw, salt)).toString("base64url")}`;
}
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86);
async function checkPassword(pw, stored) {
  const [kind, , , , salt, hash] = String(stored || DUMMY_HASH).split("$");
  if (kind !== "scrypt") return false;
  const got = await scrypt(pw, Buffer.from(salt, "base64url"));
  const want = Buffer.from(hash, "base64url");
  return got.length === want.length && crypto.timingSafeEqual(got, want) && Boolean(stored);
}
function passwordProblem(pw) {
  pw = String(pw || "");
  if (pw.length < 8) return "Use at least 8 characters for the password.";
  if (pw.length > 200) return "That password is too long.";
  if (/^(.)\1+$/.test(pw) || ["password", "12345678", "123456789", "qwerty123", "robin123"].includes(pw.toLowerCase())) return "That password is too easy to guess.";
  return null;
}

// ---------- sessions ----------
const COOKIE = "robin_s";
const MAX_AGE = 30 * 24 * 3600;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("base64url");
const hmac = (v) => crypto.createHmac("sha256", secrets.session).update(v).digest("base64url");
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function cookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((p) => p[0])
      .map(([k, ...v]) => {
        try {
          return [k, decodeURIComponent(v.join("="))];
        } catch {
          return [k, ""];
        }
      }),
  );
}
const secureCookie = () => PUBLIC_URL.startsWith("https");
const cookieFor = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie() ? "; Secure" : ""}`;
const clientIp = (req) => (SERVER_MODE && (req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "";
const isLoopback = (req) => /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || "");

function newSession(req, user) {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  db.sessions.push({ h: sha(token), uid: user.id, exp: now + MAX_AGE * 1000, createdAt: now, lastSeen: now, ua: String(req.headers["user-agent"] || "").slice(0, 160) });
  user.lastLoginAt = now;
  save();
  return token;
}
function sessionToken(req) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) return h.slice(7).trim();
  return cookies(req)[COOKIE] || "";
}
function findSession(token) {
  if (!token) return null;
  const hh = sha(token);
  const s = db.sessions.find((x) => same(x.h, hh));
  if (!s || s.exp < Date.now()) return null;
  return s;
}

// The signed-in user for this request, or null. With sign-in turned off on this PC everyone is the owner.
export function currentUser(req) {
  fresh();
  const s = findSession(sessionToken(req));
  if (s) {
    const u = db.users.find((x) => x.id === s.uid && !x.disabled);
    if (u) {
      if (Date.now() - s.lastSeen > 10 * 60 * 1000) (s.lastSeen = Date.now()), save();
      return u;
    }
  }
  if (!loginRequired()) return db.users.find((u) => u.role === "owner") || { id: "local", email: "", name: "You", role: "owner", local: true };
  return null;
}
export const requireAdmin = (u) => {
  if (!isAdmin(u)) {
    const e = new Error("Only the owner or an admin can do this.");
    e.status = 403;
    throw e;
  }
};

// Read-only link token for <img>/<video> tags on the online page, which cannot send headers.
export function mediaToken(u) {
  const exp = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
  return `${u.id}.${exp}.${hmac(`media.${u.id}.${exp}`)}`;
}
function mediaTokenOk(t) {
  const [uid, exp, sig] = String(t || "").split(".");
  if (!uid || !exp || !sig || Number(exp) < Date.now() / 1000 || !same(sig, hmac(`media.${uid}.${exp}`))) return false;
  return db.users.some((u) => u.id === uid && !u.disabled);
}

// /mcp and /media links handed to Claude: bearer header or ?key=
export function tokenOk(req, url) {
  const h = req.headers.authorization || "";
  const given = h.startsWith("Bearer ") ? h.slice(7).trim() : url.searchParams.get("key") || "";
  return Boolean(given) && same(given, MCP_TOKEN);
}
// Local Claude Desktop / Claude Code (no browser Origin) keeps working without a token on this PC.
export const mcpAllowed = (req, url) => tokenOk(req, url) || Boolean(currentUser(req)) || (!SERVER_MODE && isLoopback(req) && !req.headers.origin);
export const mediaAllowed = (req, url) => Boolean(currentUser(req)) || mediaTokenOk(url.searchParams.get("t")) || tokenOk(req, url);

// ---------- brute-force guard ----------
const fails = new Map();
function limited(key) {
  const now = Date.now();
  const t = (fails.get(key) || []).filter((x) => now - x < 15 * 60 * 1000);
  fails.set(key, t);
  return t.length >= 10;
}
const fail = (...keys) => keys.forEach((k) => fails.set(k, [...(fails.get(k) || []), Date.now()]));
const clear = (...keys) => keys.forEach((k) => fails.delete(k));
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, extra });

// ---------- who may join ----------
function joinRole(email, viaGoogle = false) {
  const inv = db.invites.find((i) => i.email === email);
  if (inv) return inv.role;
  if (db.settings.join === "open") return "member";
  if (db.settings.join === "google" && viaGoogle) return "member"; // anyone with a Google account, no email sign-ups
  if (db.settings.join === "domain" && db.settings.domain && email.endsWith(`@${db.settings.domain.replace(/^@/, "").toLowerCase()}`)) return "member";
  return null;
}
function addUser({ email, name, picture = "", passwordHash = "", googleSub = "", role }) {
  const u = { id: `u_${crypto.randomBytes(8).toString("hex")}`, email, name: String(name || email.split("@")[0]).trim().slice(0, 80), picture, passwordHash, googleSub, role, createdAt: Date.now() };
  db.users.push(u);
  db.invites = db.invites.filter((i) => i.email !== email);
  return u;
}
function setupAllowed(req, code) {
  if (!needsSetup()) return false;
  if (!SERVER_MODE) return isLoopback(req);
  return Boolean(code) && same(String(code).trim().toUpperCase(), String(SETUP_CODE).trim().toUpperCase());
}

// ---------- Google ID token check ----------
const GOOGLE_CERTS = process.env.ROBIN_GOOGLE_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs";
let jwks = { keys: [], until: 0 };
async function googleKeys(force) {
  if (!force && Date.now() < jwks.until) return jwks.keys;
  const r = await fetch(GOOGLE_CERTS);
  if (!r.ok) throw httpError(502, "Could not reach Google to check the sign-in. Try again.");
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") || "")?.[1] || 3600);
  jwks = { keys: (await r.json()).keys || [], until: Date.now() + Math.min(maxAge, 86400) * 1000 };
  return jwks.keys;
}
export async function verifyGoogleToken(credential, audience) {
  const parts = String(credential || "").split(".");
  if (parts.length !== 3) throw httpError(400, "Google sign-in sent an invalid token.");
  const dec = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
  let header, claims;
  try {
    header = dec(parts[0]);
    claims = dec(parts[1]);
  } catch {
    throw httpError(400, "Google sign-in sent an invalid token.");
  }
  if (header.alg !== "RS256" || !header.kid) throw httpError(400, "Google sign-in sent an unexpected token.");
  let jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find((k) => k.kid === header.kid);
  if (!jwk) throw httpError(401, "Google sign-in could not be checked (unknown key).");
  const okSig = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  const now = Date.now() / 1000;
  if (!okSig) throw httpError(401, "Google sign-in could not be checked (bad signature).");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) throw httpError(401, "That token did not come from Google.");
  if (!audience || claims.aud !== audience) throw httpError(401, "That Google sign-in was made for a different app.");
  if (!(claims.exp > now - 60) || claims.iat > now + 300) throw httpError(401, "That Google sign-in has expired. Try again.");
  if (claims.email_verified !== true && claims.email_verified !== "true") throw httpError(401, "Your Google email address is not verified.");
  return claims;
}

// ---------- the sign-in API (no session needed) ----------
function status() {
  return {
    setup: needsSetup(),
    setupNeedsCode: SERVER_MODE,
    loginRequired: loginRequired(),
    serverMode: SERVER_MODE,
    googleClientId: clientId(),
    join: db.settings.join,
    canSignUp: db.settings.join === "open" || db.settings.join === "domain" || db.invites.length > 0,
  };
}

// Returns { status, body, cookie? } for /api/auth/* or null when the path is not one of these.
export async function authRoute(req, p, body) {
  fresh();
  const ip = clientIp(req);
  const hosted = Boolean(req.headers.origin) && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`;
  const signedIn = (user, extra = {}) => {
    const token = newSession(req, user);
    return { status: 200, cookie: cookieFor(token, MAX_AGE), body: { ok: true, user: publicUser(user), ...(hosted ? { token } : {}), ...extra } };
  };

  if (p === "/api/auth/status" && req.method === "GET") return { status: 200, body: status() };

  if (p === "/api/auth/logout" && req.method === "POST") {
    const s = findSession(sessionToken(req));
    if (s) (db.sessions = db.sessions.filter((x) => x !== s)), save();
    return { status: 200, cookie: cookieFor("", 0), body: { ok: true } };
  }

  if (req.method !== "POST") return null;

  if (p === "/api/auth/login") {
    const email = normEmail(body.email);
    if (limited(ip) || limited(`e:${email}`)) throw httpError(429, "Too many tries. Wait 15 minutes and try again.");
    const u = db.users.find((x) => x.email === email);
    const ok = await checkPassword(body.password, u?.passwordHash);
    if (!u || !ok) {
      fail(ip, `e:${email}`);
      if (u && !u.passwordHash && u.googleSub) throw httpError(401, "This account uses Google. Click “Continue with Google”.");
      throw httpError(401, "Wrong email or password.");
    }
    if (u.disabled) throw httpError(403, "This account has been turned off. Ask the owner.");
    clear(ip, `e:${email}`);
    return signedIn(u);
  }

  if (p === "/api/auth/signup" || p === "/api/auth/setup") {
    if (limited(ip)) throw httpError(429, "Too many tries. Wait 15 minutes and try again.");
    const email = normEmail(body.email);
    if (!validEmail(email)) throw httpError(400, "Enter a valid email address.");
    const bad = passwordProblem(body.password);
    if (bad) throw httpError(400, bad);
    let role;
    if (needsSetup()) {
      if (!setupAllowed(req, body.setupCode)) {
        fail(ip);
        throw httpError(403, SERVER_MODE ? "Wrong setup code. It is printed in the Robin server log." : "Create the first account from this computer.");
      }
      role = "owner";
    } else {
      if (db.users.some((x) => x.email === email)) throw httpError(409, "There is already an account with this email. Sign in instead.");
      role = joinRole(email);
      if (!role) {
        fail(ip);
        throw httpError(403, db.settings.join === "google" ? "Use “Continue with Google” to join this Robin." : "This email has not been invited. Ask the owner to invite you.");
      }
    }
    const u = addUser({ email, name: body.name, passwordHash: await hashPassword(body.password), role });
    save();
    return signedIn(u, { created: true });
  }

  if (p === "/api/auth/google") {
    if (limited(ip)) throw httpError(429, "Too many tries. Wait 15 minutes and try again.");
    if (!clientId()) throw httpError(400, "Google sign-in is not set up yet. The owner adds a Google Client ID in Settings → Account & team.");
    let claims;
    try {
      claims = await verifyGoogleToken(body.credential, clientId());
    } catch (e) {
      fail(ip);
      throw e;
    }
    const email = normEmail(claims.email);
    let u = db.users.find((x) => x.googleSub === claims.sub) || db.users.find((x) => x.email === email);
    if (u) {
      if (u.disabled) throw httpError(403, "This account has been turned off. Ask the owner.");
      if (u.googleSub && u.googleSub !== claims.sub) throw httpError(409, "This email is linked to a different Google account.");
      u.googleSub = claims.sub;
      if (claims.picture) u.picture = claims.picture;
      if (!u.name && claims.name) u.name = claims.name;
      return signedIn(u);
    }
    let role;
    if (needsSetup()) {
      if (!setupAllowed(req, body.setupCode)) {
        fail(ip);
        throw httpError(403, SERVER_MODE ? "Enter the setup code first. It is printed in the Robin server log." : "Create the first account from this computer.");
      }
      role = "owner";
    } else {
      role = joinRole(email, true);
      if (!role) throw httpError(403, `${email} has not been invited. Ask the owner to invite you.`);
    }
    u = addUser({ email, name: claims.name, picture: claims.picture || "", googleSub: claims.sub, role });
    save();
    return signedIn(u, { created: true });
  }

  return null;
}

// ---------- signed-in account + team API ----------
export async function accountRoute(req, p, body, user) {
  const m = req.method;
  if (p === "/api/me" && m === "GET") return { user: publicUser(user), local: Boolean(user.local), mediaToken: user.local ? "" : mediaToken(user), loginRequired: loginRequired(), serverMode: SERVER_MODE };
  if (user.local && (p === "/api/me" || p.startsWith("/api/me/"))) throw httpError(400, "Create an account first."); // not /api/media
  if (p === "/api/me" && m === "POST") {
    if (typeof body.name === "string" && body.name.trim()) user.name = body.name.trim().slice(0, 80);
    save();
    return { user: publicUser(user) };
  }
  if (p === "/api/me/password" && m === "POST") {
    if (user.passwordHash && !user.mustChange && !(await checkPassword(body.current, user.passwordHash))) throw httpError(401, "Your current password is wrong.");
    const bad = passwordProblem(body.password);
    if (bad) throw httpError(400, bad);
    user.passwordHash = await hashPassword(body.password);
    user.mustChange = false;
    const keep = sha(sessionToken(req));
    db.sessions = db.sessions.filter((s) => s.uid !== user.id || s.h === keep);
    save();
    return { user: publicUser(user) };
  }
  if (p === "/api/me/logout-all" && m === "POST") {
    db.sessions = db.sessions.filter((s) => s.uid !== user.id);
    save();
    return { ok: true };
  }

  if (!p.startsWith("/api/users") && p !== "/api/auth/settings") return null;
  requireAdmin(user);
  const view = () => ({
    users: db.users.map(publicUser),
    invites: db.invites,
    settings: { ...db.settings, googleMode: googleMode(), customClientId: googleMode() === "custom" ? db.settings.googleClientId || "" : "", googleClientId: clientId(), googleFromEnv: Boolean(process.env.GOOGLE_CLIENT_ID), builtinGoogle: builtinGoogleOk() },
    serverMode: SERVER_MODE,
    sessions: Object.fromEntries(db.users.map((u) => [u.id, db.sessions.filter((s) => s.uid === u.id).length])),
  });
  if (p === "/api/users" && m === "GET") return view();

  if (p === "/api/auth/settings" && m === "POST") {
    const before = { ...db.settings };
    const bad = (msg) => ((db.settings = before), httpError(400, msg));
    if (body.join && ["invite", "domain", "google", "open"].includes(body.join)) db.settings.join = body.join;
    if (typeof body.domain === "string") db.settings.domain = body.domain.trim().replace(/^@/, "").toLowerCase().slice(0, 120);
    if (typeof body.googleClientId === "string") {
      const id = body.googleClientId.trim();
      if (id && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw bad("That doesn't look like a Google Client ID. It ends with .apps.googleusercontent.com");
      db.settings.googleClientId = id;
      if (!body.googleMode) db.settings.googleMode = id ? "custom" : "off";
    }
    if (["builtin", "custom", "off"].includes(body.googleMode)) {
      if (body.googleMode === "custom" && !db.settings.googleClientId) throw bad("Paste your Google Client ID first.");
      db.settings.googleMode = body.googleMode;
    }
    if (typeof body.requireLocal === "boolean" && !SERVER_MODE) {
      if (!body.requireLocal && user.role !== "owner") throw ((db.settings = before), httpError(403, "Only the owner can turn off sign-in."));
      db.settings.requireLocal = body.requireLocal;
    }
    if (db.settings.join === "domain" && !db.settings.domain) throw bad("Add the email domain, e.g. yourcompany.com");
    if (db.settings.join === "google" && !clientId()) throw bad("Turn on Sign in with Google first, or nobody new can join.");
    save();
    return view();
  }

  if (p === "/api/users/invite" && m === "POST") {
    const email = normEmail(body.email);
    if (!validEmail(email)) throw httpError(400, "Enter a valid email address.");
    if (db.users.some((u) => u.email === email)) throw httpError(409, "That person already has an account.");
    const role = body.role === "admin" ? "admin" : "member";
    db.invites = [...db.invites.filter((i) => i.email !== email), { email, role, by: user.id, at: Date.now() }];
    save();
    return view();
  }
  let mm = /^\/api\/users\/invites\/([^/]+)$/.exec(p);
  if (mm && m === "DELETE") {
    const email = normEmail(decodeURIComponent(mm[1]));
    db.invites = db.invites.filter((i) => i.email !== email);
    save();
    return view();
  }

  mm = /^\/api\/users\/(u_[a-f0-9]+)(\/reset-password)?$/.exec(p);
  if (!mm) return null;
  const target = db.users.find((u) => u.id === mm[1]);
  if (!target) throw httpError(404, "No such user.");
  const guard = () => {
    if (target.role === "owner" && user.role !== "owner") throw httpError(403, "Only the owner can change the owner's account.");
    if (target.id === user.id) throw httpError(400, "Use your own account page for this.");
  };
  if (mm[2] && m === "POST") {
    guard();
    const temp = crypto.randomBytes(9).toString("base64url");
    target.passwordHash = await hashPassword(temp);
    target.mustChange = true;
    db.sessions = db.sessions.filter((s) => s.uid !== target.id);
    save();
    return { ...view(), tempPassword: temp };
  }
  if (m === "POST") {
    guard();
    if (body.role !== undefined) {
      if (!ROLES.includes(body.role)) throw httpError(400, "Unknown role.");
      if (body.role === "owner") {
        if (user.role !== "owner") throw httpError(403, "Only the owner can hand over ownership.");
        user.role = "admin";
      }
      target.role = body.role;
    }
    if (typeof body.disabled === "boolean") {
      target.disabled = body.disabled;
      if (body.disabled) db.sessions = db.sessions.filter((s) => s.uid !== target.id);
    }
    save();
    return view();
  }
  if (m === "DELETE") {
    guard();
    db.users = db.users.filter((u) => u.id !== target.id);
    db.sessions = db.sessions.filter((s) => s.uid !== target.id);
    save();
    return view();
  }
  return null;
}

// For scripts/reset-password.mjs
export async function resetPasswordCli(email) {
  fresh();
  const u = db.users.find((x) => x.email === normEmail(email));
  if (!u) return null;
  const temp = crypto.randomBytes(9).toString("base64url");
  u.passwordHash = await hashPassword(temp);
  u.mustChange = true;
  u.disabled = false;
  db.sessions = db.sessions.filter((s) => s.uid !== u.id);
  save();
  return { email: u.email, temp };
}
export const listUsersCli = () => db.users.map((u) => `${u.email}  (${u.role}${u.disabled ? ", turned off" : ""})`);
export const needsSetupNow = needsSetup;

// ---------- browser origins ----------
// The online interface (GitHub Pages) may drive Robin on this PC. Change or clear with ROBIN_ALLOWED_ORIGINS.
export const HOSTED_ORIGINS = SERVER_MODE
  ? (process.env.ROBIN_ALLOWED_ORIGINS || "").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean)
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
  if (!SERVER_MODE && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;
  if (PUBLIC_URL && o === new URL(PUBLIC_URL).origin) return true;
  return o === `http://${req.headers.host}` || o === `https://${req.headers.host}`;
}
