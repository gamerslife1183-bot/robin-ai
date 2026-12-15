# Put Robin.ai on an Oracle Cloud free server

When you're done, Robin runs 24/7 at an `https://` address you can open from any device. Everyone signs in with their own account (email and password, or Google), and Claude connects with a secret token.

On your own PC Robin works the same way, with your own account on that PC.

---

## 1. Create the free server (about 10 minutes, in the Oracle website)

1. Sign up at **cloud.oracle.com** and choose the Free Tier. Oracle asks for a card to check you're a real person. "Always Free" servers are not charged.
2. Open the menu ☰, then **Compute → Instances → Create instance**.
3. **Image:** click *Change image* and pick **Canonical Ubuntu 24.04**.
4. **Shape:** click *Change shape*, then **Ampere → VM.Standard.A1.Flex**. Set **2 OCPUs and 12 GB memory** (the free allowance is up to 4 OCPUs and 24 GB). It must say *Always Free-eligible*.
   - If it says *Out of capacity*, try another *Availability domain*, or try again later.
   - You can also use **VM.Standard.E2.1.Micro**. It is free too, but it only has 1 GB of memory, so video stitching will be slower.
5. **Networking:** keep the defaults, and make sure **Assign a public IPv4 address** is on.
6. **SSH keys:** pick **Generate a key pair for me**, then click **Save private key**. Keep that `.key` file safe. It is the only way into the server.
7. Click **Create**. When the server shows *Running*, copy its **Public IP address**.

## 2. Open the web ports (2 minutes)

Oracle blocks web traffic until you allow it:

1. On the server's page, click the **Subnet** link (under *Primary VNIC*), then **Security Lists**, then the **Default Security List**.
2. Click **Add Ingress Rules** and add two rules. Use Source CIDR `0.0.0.0/0` and IP protocol **TCP** for both:
   - Destination port **80**
   - Destination port **443**

The setup script opens the same ports inside the server for you.

## 3. Upload and install Robin (one command, about 5 minutes)

Open PowerShell in the `robin-ai` folder. Put in your IP and the path to your key file:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\deploy.ps1 -Ip 140.238.1.2 -Key "$HOME\Downloads\ssh-key-2026-12-15.key"
```

The first time, SSH asks *"Are you sure you want to continue connecting?"*. That is normal, and the script answers it for you.

The script:
- installs Node.js, ffmpeg and Caddy (the web server that handles HTTPS)
- installs Robin as a service that restarts on its own
- turns on HTTPS
- creates a one-time setup code for the owner account

At the end it prints:

```
Done. Open: https://140-238-1-2.sslip.io
Setup code: 3F9A1C-7B2E04
```

**Keep that code until you've created your account.** If you don't own a domain, the address uses `sslip.io`, a free name service that points at your IP.

## 4. First sign-in

1. Open the address. Robin asks you to **create the owner account**: enter the setup code, your name, email and a password.
2. Go to **Settings** and paste your API keys. Your local keys are not uploaded.
3. Optional: open **Account & team** (your picture at the bottom of the left bar) to turn on **Sign in with Google** and invite people. The page lists the exact steps; add your server address (for example `https://140-238-1-2.sslip.io`) as an authorized JavaScript origin.
4. Go to **MCP**. The commands there now point to your server and include your secret token. Run the Claude Code command, or paste the Claude Desktop config. Claude can then use Robin from anywhere.

---

## Everyday tasks

**Update Robin after changes.** Run the same `deploy.ps1` command again. Your media, chats, keys and accounts are kept.

**Use your own domain.** At your domain provider, add an **A record** (for example `robin.yourdomain.com`) pointing to the server IP. Then run:
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\deploy.ps1 -Ip 140.238.1.2 -Key "...\ssh-key.key" -Domain robin.yourdomain.com
```

**Change your password.** In Robin: **Account & team** → Change password.

**Forgot the owner password?**
```powershell
ssh -i "...\ssh-key.key" ubuntu@140.238.1.2
```
Then, on the server:
```bash
cd /opt/robin && sudo -u robin env DATA_DIR=/var/lib/robin node scripts/reset-password.mjs you@example.com
```
It prints a one-time password. Sign in with it and Robin asks you to choose a new one. Teammates' passwords can be reset from **Account & team**.

**See logs if something is wrong.** On the server: `sudo journalctl -u robin -n 100` (Robin) or `sudo journalctl -u caddy -n 50` (HTTPS).

**Back up everything to your PC.**
```powershell
ssh -i "...\ssh-key.key" ubuntu@140.238.1.2 "sudo tar -czf - -C /var/lib robin" > robin-backup.tgz
```

## Good to know

- **Local AI tools** (Ollama, Automatic1111, ComfyUI on your PC) can't be reached from the server. Cloud providers (Claude, Google, OpenAI, fal, Replicate, ElevenLabs) work normally.
- **API usage is still billed** by each provider. The server is free, but the AI calls are not.
- **Security:**
  - Passwords are stored as scrypt hashes; sign-ins last 30 days and can be ended with **Sign out everywhere**.
  - After 10 wrong tries, that address (and that email) is locked out for 15 minutes.
  - The first account can only be created with the setup code, so nobody can claim your server before you.
  - Only the owner and admins can see or change API keys and manage the team.
  - Media links Robin hands to Claude carry the token, so share them carefully.
- **Oracle may reclaim Always Free servers that sit almost completely idle for a week.** Normal use keeps it active. If you're worried, upgrading the account to Pay-As-You-Go stops reclaiming, and Always Free resources stay free.
