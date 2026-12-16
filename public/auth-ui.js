// Sign-in screens (email + password, Sign in with Google) and the Account & team page.
import { S, api, h, toast, busy, field, copyBtn, openModal, confirmBox, HOSTED, BASE, auth, authHeaders } from "./core.js";

const ONLINE_ORIGIN = "https://gamerslife1183-bot.github.io";

export async function authStatus() {
  const r = await fetch(`${BASE}/api/auth/status`, { headers: authHeaders(), cache: "no-store" });
  if (r.status === 404) return { legacy: true }; // an older Robin without accounts: it still works, just without sign-in
  if (!r.ok) throw new Error(`Robin answered ${r.status}`);
  return r.json();
}

async function post(path, body) {
  const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Failed (${r.status})`);
  return d;
}

// ---------- Google Identity Services ----------
let gisLoading;
function loadGoogle() {
  gisLoading ||= new Promise((ok, bad) => {
    if (window.google?.accounts?.id) return ok();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => bad(new Error("Could not load Google sign-in. Check your internet connection."));
    document.head.append(s);
  });
  return gisLoading;
}
function googleButton(clientId, { text = "continue_with", onCredential }) {
  const box = h("div.g-btn");
  if (!clientId) {
    box.append(h("button.btn.block.g-fake", { type: "button", disabled: true, title: "Not set up yet" }, googleLogo(), "Continue with Google"));
    return box;
  }
  box.append(h("div.g-wait", "Loading Google…"));
  loadGoogle()
    .then(() => {
      google.accounts.id.initialize({ client_id: clientId, callback: (r) => onCredential(r.credential), ux_mode: "popup", auto_select: false, cancel_on_tap_outside: true, itp_support: true });
      box.replaceChildren();
      google.accounts.id.renderButton(box, { type: "standard", theme: "filled_black", size: "large", text, shape: "pill", logo_alignment: "left", width: 316 });
    })
    .catch((e) => box.replaceChildren(h("div.small.muted", e.message)));
  return box;
}
const googleLogo = () =>
  h("span", { style: { display: "inline-grid" }, html: '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' });

// ---------- full-screen sign-in ----------
function shell(...kids) {
  const wrap = h(
    "div.auth-wrap",
    h(
      "div.auth-side",
      h("img", { src: "logo.svg", width: 64, height: 64, alt: "" }),
      h("h2", "Make ads that look real."),
      h("p", "Scripts, actors, product shots and videos with Claude, Gemini, Veo, Kling and your own GPU, in one studio."),
      h("ul", h("li", "Your keys stay on your machine"), h("li", "Invite your team with their Google account"), h("li", "Every image and video in one library")),
    ),
    h("div.auth-main", h("div.auth-card", ...kids)),
  );
  document.getElementById("auth-root")?.remove();
  const root = h("div#auth-root", wrap);
  document.body.append(root);
  return root;
}

// Online page, but Robin isn't running on this computer (yet): sign-in comes first.
// Signing in needs the Robin app, so this waits for it and opens the normal sign-in when it appears.
// Making images on this device's GPU is offered as "skip for now".
export function connectScreen({ onSkip, findRobin }) {
  const win = "irm https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.ps1 | iex";
  const mac = "curl -fsSL https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.sh | bash";
  const code = (t) => h("pre.auth-code", t);
  const dot = h("span.auth-dot");
  const statusText = h("span", "Looking for Robin on this computer…");
  const status = h("div.auth-status", dot, statusText);
  const lna = h("div.auth-note", { style: { display: "none" } });
  const root = shell(
    h("h1", "Sign in to Robin"),
    h("p.auth-sub", "Your studio runs in the Robin app on your computer. Start it and this page opens the sign-in by itself."),
    status,
    lna,
    h("details.auth-help", { open: true },
      h("summary", "Robin is installed - how do I start it?"),
      h("div.small", h("b", "Windows: "), "double-click ", h("b", "Robin.ai"), " on your desktop."),
      h("div.small", h("b", "Mac / Linux: "), "run ", h("code", "~/Robin.ai/start.sh"), " in Terminal."),
    ),
    h("details.auth-help",
      h("summary", "Not installed yet? Install it free"),
      h("div.small", h("b", "Windows"), " (PowerShell)"), code(win), h("div.row", copyBtn(win, "Copy")),
      h("div.small", h("b", "Mac / Linux"), " (Terminal)"), code(mac), h("div.row", copyBtn(mac, "Copy")),
    ),
    h("div.auth-or", h("span", "or")),
    h("button.btn.block", { onclick: () => { root.remove(); onSkip(); } }, "Skip for now - make images on this device's GPU"),
    h("div.auth-foot", "Free and private: the picture is made in your browser. Videos, the agent and saving to your studio need sign-in."),
    h("div.auth-foot.auth-legal", h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "Privacy"), " · ", h("a", { href: "terms.html", target: "_blank", rel: "noopener" }, "Terms")),
  );
  // Chrome/Edge ask before a website may reach apps on this computer. If that was blocked, say how to undo it.
  const checkPermission = async () => {
    for (const name of ["local-network-access", "loopback-network", "local-network"]) {
      try {
        const p = await navigator.permissions.query({ name });
        const show = () => {
          if (p.state === "denied") {
            lna.style.display = "";
            lna.replaceChildren(h("b", "Your browser is blocking this page from reaching Robin. "), "Click the icon at the left of the address bar, open ", h("b", "Site settings"), ", set ", h("b", "Local network access"), " to ", h("b", "Allow"), ", then reload.");
          } else if (p.state === "prompt") {
            lna.style.display = "";
            lna.replaceChildren("If your browser asks to let this site reach devices on your local network, choose ", h("b", "Allow"), ": that's how it talks to the Robin app.");
          } else lna.style.display = "none";
        };
        show();
        p.onchange = show;
        return;
      } catch {}
    }
  };
  // only a public website (the online page) needs that permission; a page on this computer doesn't
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) checkPermission();
  let stop = false;
  const look = async () => {
    if (stop || !root.isConnected) return;
    if (await findRobin()) {
      stop = true;
      dot.classList.add("ok");
      statusText.textContent = "Found Robin - opening sign-in…";
      return setTimeout(() => location.reload(), 600);
    }
    setTimeout(look, 3000);
  };
  setTimeout(look, 1500);
  return root;
}

// Shows the sign-in / create-account screen. Resolves once signed in.
export function signIn(st) {
  return new Promise((resolve) => {
    let mode = st.setup ? "setup" : "signin";
    const done = (d) => {
      if (d.token) auth.token = d.token;
      document.getElementById("auth-root")?.remove();
      resolve(d.user);
    };
    const render = () => {
      const err = h("div.auth-err");
      const show = (e) => (err.textContent = e.message);
      const setupCode = h("input", { type: "text", placeholder: "Setup code from the server log", autocomplete: "one-time-code", spellcheck: "false" });
      const name = h("input", { type: "text", placeholder: "Your name", autocomplete: "name" });
      const email = h("input", { type: "email", placeholder: "you@example.com", autocomplete: "email", required: true });
      const pw = h("input", { type: "password", placeholder: mode === "signin" ? "Password" : "Create a password (8+ characters)", autocomplete: mode === "signin" ? "current-password" : "new-password", required: true });
      const creating = mode !== "signin";
      const codeNeeded = mode === "setup" && st.setupNeedsCode;
      const g = googleButton(st.googleClientId, {
        text: creating ? "signup_with" : "continue_with",
        onCredential: async (credential) => {
          err.textContent = "";
          try {
            done(await post("/api/auth/google", { credential, setupCode: setupCode.value.trim() }));
          } catch (e) {
            show(e);
          }
        },
      });
      const submit = h("button.btn.primary.block", { type: "submit" }, mode === "setup" ? "Create owner account" : creating ? "Create account" : "Sign in");
      const form = h(
        "form.auth-form",
        {
          onsubmit: async (e) => {
            e.preventDefault();
            err.textContent = "";
            await busy(submit, async () => {
              const body = { email: email.value, password: pw.value, name: name.value, setupCode: setupCode.value.trim() };
              done(await post(mode === "setup" ? "/api/auth/setup" : creating ? "/api/auth/signup" : "/api/auth/login", body));
            }).catch(show);
          },
        },
        creating ? name : null,
        email,
        pw,
        submit,
      );
      shell(
        h("h1", mode === "setup" ? "Create your Robin account" : creating ? "Create your account" : "Welcome back"),
        h(
          "p.auth-sub",
          mode === "setup"
            ? "You'll be the owner: you manage the API keys and who else can sign in."
            : creating
              ? "Use the email address you were invited with."
              : "Sign in to your Robin studio.",
        ),
        codeNeeded ? field("Setup code", setupCode, "printed when the server starts") : null,
        // Google shows only once the owner has added a Client ID; until then email is the only way in.
        st.googleClientId ? g : null,
        st.googleClientId ? h("div.auth-or", h("span", "or with email")) : null,
        form,
        err,
        mode === "setup" && !st.googleClientId ? h("div.auth-foot", "Want “Continue with Google” too? You can turn it on in Account & team right after this.") : null,
        mode === "signin" && st.canSignUp ? h("div.auth-switch", "New here? ", h("a", { href: "#", onclick: (e) => (e.preventDefault(), (mode = "signup"), render()) }, "Create an account")) : null,
        mode === "signup" ? h("div.auth-switch", "Already have an account? ", h("a", { href: "#", onclick: (e) => (e.preventDefault(), (mode = "signin"), render()) }, "Sign in")) : null,
        mode === "signin" ? h("div.auth-foot", "Forgot your password? Ask the owner to reset it in Account & team.") : null,
        HOSTED ? h("div.auth-foot", `Signing in to the Robin app on this computer (${BASE}).`) : null,
        h("div.auth-foot.auth-legal", h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "Privacy"), " · ", h("a", { href: "terms.html", target: "_blank", rel: "noopener" }, "Terms")),
      );
      (creating ? name : email).focus();
    };
    render();
  });
}

// After an admin reset the password, pick a new one before going on.
export function chooseNewPassword(user) {
  return new Promise((resolve) => {
    const pw = h("input", { type: "password", placeholder: "New password (8+ characters)", autocomplete: "new-password" });
    const pw2 = h("input", { type: "password", placeholder: "Type it again", autocomplete: "new-password" });
    const err = h("div.auth-err");
    const btn = h("button.btn.primary.block", { type: "submit" }, "Save and continue");
    shell(
      h("h1", "Choose a new password"),
      h("p.auth-sub", `Hi ${user.name || user.email}. Your password was reset, so pick a new one to continue.`),
      h(
        "form.auth-form",
        {
          onsubmit: async (e) => {
            e.preventDefault();
            err.textContent = "";
            if (pw.value !== pw2.value) return (err.textContent = "The two passwords don't match.");
            await busy(btn, async () => {
              const r = await api("/api/me/password", { body: { password: pw.value } });
              document.getElementById("auth-root")?.remove();
              resolve(r.user);
            }).catch((x) => (err.textContent = x.message));
          },
        },
        pw,
        pw2,
        btn,
      ),
      err,
    );
    pw.focus();
  });
}

export async function signOut() {
  await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: "{}" }).catch(() => {});
  auth.token = "";
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {}
  location.reload();
}

export const avatar = (u, size = 30) =>
  u?.picture
    ? h("img.u-av", { src: u.picture, width: size, height: size, alt: "", referrerpolicy: "no-referrer" })
    : h("span.u-av", { style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px` } }, (u?.name || u?.email || "?").trim()[0].toUpperCase());

// ---------- Account & team page ----------
const ROLE_TEXT = { owner: "Owner", admin: "Admin", member: "Member" };
const ago = (t) => {
  if (!t) return "never";
  const s = (Date.now() - t) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

export async function account(root) {
  const me = (await api("/api/me")).user;
  S.me = me;
  const admin = me.role === "owner" || me.role === "admin";
  const inner = h("div.view-inner", h("h1", "Account & team"), h("p.lead", admin ? "Your profile, who can sign in to this Robin, and how they sign in." : "Your profile and sign-in."));
  root.append(inner);

  // --- profile
  const name = h("input", { type: "text", value: me.name || "" });
  const cur = h("input", { type: "password", placeholder: "Current password", autocomplete: "current-password" });
  const nw = h("input", { type: "password", placeholder: "New password (8+ characters)", autocomplete: "new-password" });
  inner.append(
    h(
      "div.card.stack",
      h(
        "div.row",
        { style: { gap: "16px", alignItems: "center" } },
        avatar(me, 56),
        h("div.stack", { style: { gap: "4px" } }, h("div.row", h("b", { style: { fontSize: "17px" } }, me.name || me.email), h("span.badge.ok", ROLE_TEXT[me.role])), h("div.small.muted", me.email), h("div.row.small", me.google ? h("span.badge", "Google linked") : null, me.password ? h("span.badge", "Password set") : null)),
        h("div", { style: { marginLeft: "auto" } }, h("div.row", h("button.btn.sm", { onclick: signOut }, "Sign out"), h("button.btn.sm.ghost", { onclick: (e) => busy(e.currentTarget, async () => { if (!(await confirmBox("Sign out everywhere?", "Every device and browser is signed out, including this one.", { ok: "Sign out everywhere" }))) return; await api("/api/me/logout-all", { body: {} }); signOut(); }) }, "Sign out everywhere"))),
      ),
      h("div.grid.cols-2", { style: { marginTop: "8px" } },
        h("div.stack", field("Name", name), h("div.row", h("button.btn.sm", { onclick: (e) => busy(e.currentTarget, async () => { await api("/api/me", { body: { name: name.value } }); toast("Name saved", "ok"); window.dispatchEvent(new Event("robin:brands")); }) }, "Save name"))),
        h("div.stack",
          field(me.password ? "Change password" : "Add a password", h("div.stack", { style: { gap: "8px" } }, me.password ? cur : null, nw), me.password ? null : "so you can also sign in without Google"),
          h("div.row", h("button.btn.sm", { onclick: (e) => busy(e.currentTarget, async () => { await api("/api/me/password", { body: { current: cur.value, password: nw.value } }); cur.value = nw.value = ""; toast("Password saved. Other devices were signed out.", "ok"); }) }, "Save password")),
        ),
      ),
    ),
  );
  if (!admin) return;

  // --- team + settings (admins)
  const teamBox = h("div");
  const settingsBox = h("div");
  inner.append(h("h2", { style: { marginTop: "26px" } }, "Team"), teamBox, h("h2", { style: { marginTop: "26px" } }, "Sign-in settings"), settingsBox);
  const draw = (v) => {
    drawTeam(teamBox, v, me, draw);
    drawSettings(settingsBox, v, me, draw);
  };
  draw(await api("/api/users"));
}

function drawTeam(box, v, me, redraw) {
  const email = h("input", { type: "email", placeholder: "teammate@gmail.com" });
  const role = h("select", h("option", { value: "member" }, "Member - can use every tool"), h("option", { value: "admin" }, "Admin - can also manage keys and team"));
  const act = (fn) => (e) => busy(e.currentTarget, async () => redraw(await fn())).catch(() => {});
  const rows = v.users.map((u) => {
    const self = u.id === me.id;
    const locked = self || (u.role === "owner" && me.role !== "owner");
    const roleSel = h(
      "select.sm",
      { disabled: locked, onchange: async (e) => {
        const want = e.target.value;
        if (want === "owner" && !(await confirmBox(`Make ${u.email} the owner?`, "You will become an admin. Only the owner can change who owns this studio.", { ok: "Make owner", danger: false }))) return redraw(v);
        try { redraw(await api(`/api/users/${u.id}`, { body: { role: want } })); if (want === "owner") location.reload(); } catch (er) { toast(er.message, "bad"); redraw(v); }
      } },
      ...["member", "admin", ...(me.role === "owner" ? ["owner"] : [])].map((r) => h("option", { value: r, selected: u.role === r }, ROLE_TEXT[r])),
      u.role === "owner" && me.role !== "owner" ? h("option", { value: "owner", selected: true }, "Owner") : null,
    );
    return h(
      "div.team-row",
      { class: u.disabled ? "off" : "" },
      avatar(u, 34),
      h("div.stack", { style: { gap: "2px", minWidth: 0 } }, h("div.row", h("b", u.name || u.email), self ? h("span.badge", "you") : null, u.disabled ? h("span.badge.bad", "turned off") : null), h("div.small.muted", `${u.email} · ${[u.google ? "Google" : null, u.password ? "password" : null].filter(Boolean).join(" + ") || "no sign-in yet"} · last sign-in ${ago(u.lastLoginAt)}`)),
      h("div.row", { style: { marginLeft: "auto", flexWrap: "nowrap" } },
        roleSel,
        locked ? null : h("button.btn.sm.ghost", { title: "Make a temporary password", onclick: (e) => busy(e.currentTarget, async () => {
          if (!(await confirmBox(`Reset the password for ${u.email}?`, "They are signed out and must choose a new password.", { ok: "Reset password" }))) return;
          const r = await api(`/api/users/${u.id}/reset-password`, { body: {} });
          redraw(r);
          openModal("Temporary password", h("div.stack", h("div", `Give this to ${u.email}. They sign in with it once, then choose their own password.`), h("pre.prompt-box", { style: { fontSize: "16px", margin: 0 } }, r.tempPassword), h("div.row", copyBtn(r.tempPassword, "Copy password"))));
        }).catch(() => {}) }, "Reset password"),
        locked ? null : h("button.btn.sm.ghost", { onclick: act(() => api(`/api/users/${u.id}`, { body: { disabled: !u.disabled } })) }, u.disabled ? "Turn on" : "Turn off"),
        locked ? null : h("button.btn.sm.ghost.danger", { onclick: act(async () => { if (!(await confirmBox(`Remove ${u.email}?`, "They lose access to this studio. Their creations stay in the library.", { ok: "Remove" }))) return v; return api(`/api/users/${u.id}`, { method: "DELETE" }); }) }, "Remove"),
      ),
    );
  });
  const invites = v.invites.map((i) =>
    h("div.team-row.invite", h("span.u-av", { style: { width: "34px", height: "34px" } }, "✉"), h("div.stack", { style: { gap: "2px" } }, h("b", i.email), h("div.small.muted", `invited as ${ROLE_TEXT[i.role].toLowerCase()} · ${ago(i.at)}`)), h("button.btn.sm.ghost", { style: { marginLeft: "auto" }, onclick: act(() => api(`/api/users/invites/${encodeURIComponent(i.email)}`, { method: "DELETE" })) }, "Cancel invite")),
  );
  const where = HOSTED ? ONLINE_ORIGIN + "/robin-ai/" : location.origin;
  box.replaceChildren(
    h(
      "div.card.stack",
      h("div.team-list", ...rows, ...invites),
      h("div.row", { style: { marginTop: "6px", flexWrap: "nowrap" } }, email, role, h("button.btn.primary", { onclick: act(() => api("/api/users/invite", { body: { email: email.value, role: role.value } })) }, "Invite")),
      h(
        "div.small.muted",
        v.serverMode
          ? `They open ${where} and sign in with Google or create a password using that email.`
          : "Robin is running on this computer only, so teammates can sign in here on this PC. To give people their own logins from anywhere, run Robin on a server (see DEPLOY.md) and invite them there.",
      ),
    ),
  );
}

function drawSettings(box, v, me, redraw) {
  const st = v.settings;
  const join = h("select", h("option", { value: "invite", selected: st.join === "invite" }, "Only people I invite"), h("option", { value: "domain", selected: st.join === "domain" }, "Anyone with an email at my domain"), h("option", { value: "google", selected: st.join === "google" }, "Anyone who signs in with Google"), h("option", { value: "open", selected: st.join === "open" }, "Anyone who can open Robin"));
  const domain = h("input", { type: "text", value: st.domain || "", placeholder: "yourcompany.com" });
  const domainField = field("Email domain", domain);
  const sync = () => (domainField.style.display = join.value === "domain" ? "" : "none");
  join.onchange = sync;
  sync();
  const gmode = h(
    "select",
    { disabled: st.googleFromEnv },
    h("option", { value: "builtin", selected: st.googleMode === "builtin", disabled: !st.builtinGoogle }, "On - Robin's built-in Google sign-in"),
    h("option", { value: "custom", selected: st.googleMode === "custom" }, "On - my own Google Client ID"),
    h("option", { value: "off", selected: st.googleMode === "off" }, "Off"),
  );
  const cid = h("input", { type: "text", value: st.customClientId || "", placeholder: "1234567890-abc123.apps.googleusercontent.com", disabled: st.googleFromEnv, spellcheck: "false" });
  const requireLocal = h("input", { type: "checkbox", checked: st.requireLocal !== false });
  const origins = [...new Set([location.origin.startsWith("http://localhost") || location.origin.startsWith("http://127.") ? location.origin : null, HOSTED ? location.origin : null, "http://localhost:4477", ONLINE_ORIGIN].filter(Boolean))];
  const steps = h(
    "details.g-steps",
    h("summary", "How to get your own Google Client ID (free, about 3 minutes)"),
    h(
      "ol",
      h("li", "Open ", h("a", { href: "https://console.cloud.google.com/auth/clients", target: "_blank", rel: "noopener" }, "Google Cloud Console → Clients"), " and sign in. Pick or create a project (any name, e.g. Robin)."),
      h("li", "If asked to set up the consent screen (Google Auth Platform): app name “Robin”, your email as support email, audience ", h("b", "External"), ", then finish. Under ", h("b", "Audience"), " click ", h("b", "Publish app"), " so anyone you invite can sign in (only basic profile and email are asked for)."),
      h("li", "Click ", h("b", "Create client"), " → type ", h("b", "Web application"), " → name it Robin."),
      h("li", "Under ", h("b", "Authorized JavaScript origins"), " add each of these:", h("div.stack", { style: { gap: "6px", margin: "8px 0" } }, ...origins.map((o) => h("div.row", h("code", o), copyBtn(o, "Copy"))))),
      h("li", "Leave redirect URIs empty, click ", h("b", "Create"), ", copy the ", h("b", "Client ID"), " (ends with .apps.googleusercontent.com) and paste it above. No client secret is needed."),
      h("li", "New origins can take a few minutes to start working on Google's side."),
    ),
  );
  const cidField = field("Your Google Client ID", cid);
  const gNote = h("div.small.muted");
  const gsync = () => {
    const m = st.googleFromEnv ? "env" : gmode.value;
    cidField.style.display = m === "custom" ? "" : "none";
    steps.style.display = m === "custom" ? "" : "none";
    gNote.textContent =
      m === "builtin" ? "✓ Works right away on this computer (localhost:4477) and on the online page. Nothing to set up."
      : m === "off" ? (st.builtinGoogle ? "People sign in with email and password only." : "People sign in with email and password only. Robin's built-in Google sign-in only works for a local Robin on port 4477; to use Google here, add your own Client ID.")
      : m === "custom" ? "Use this if Robin runs on a server or another address. Make a Web client in Google Cloud and add this address as an Authorized JavaScript origin."
      : "";
  };
  gmode.onchange = gsync;
  gsync();
  box.replaceChildren(
    h(
      "div.card.stack",
      h("div.grid.cols-2", field("Who can create an account", join), domainField),
      field("Sign in with Google", gmode, st.googleFromEnv ? "set by GOOGLE_CLIENT_ID on the server" : ""),
      gNote,
      cidField,
      steps,
      v.serverMode
        ? h("div.small.muted", "Robin runs as a server, so everyone must always sign in.")
        : h("label.row", { style: { gap: "10px", cursor: "pointer" } }, requireLocal, h("span", h("b", "Require sign-in on this computer"), h("span.small.muted", " - turn off to open Robin without signing in (only the owner can change this)"))),
      h("div.row.end", h("button.btn.primary", { onclick: (e) => busy(e.currentTarget, async () => {
        const body = { join: join.value, domain: domain.value, ...(st.googleFromEnv ? {} : gmode.value === "custom" ? { googleClientId: cid.value, googleMode: "custom" } : { googleMode: gmode.value }) };
        if (!v.serverMode && me.role === "owner") body.requireLocal = requireLocal.checked;
        redraw(await api("/api/auth/settings", { body }));
        toast("Sign-in settings saved", "ok");
      }).catch(() => {}) }, "Save sign-in settings")),
    ),
  );
}
