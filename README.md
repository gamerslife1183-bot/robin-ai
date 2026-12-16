<p align="center"><img src="brand/robin-mark-no-background.svg" width="110" alt="Robin.ai logo"></p>

# Robin.ai: UGC creative studio

Robin.ai runs on your own PC. It brings several AI providers into one studio for making UGC ad images and videos:

| Provider | What Robin uses it for |
|---|---|
| **Claude (Anthropic)** | The brain: the Robin agent, scripts, hooks, CopyLab remakes and prompt enhancing |
| **Google Gemini API** | Nano Banana and Imagen 4 images, Veo 3 / 3.1 videos with voice, and video analysis |
| **Google Vertex AI** (optional) | Gemini text and Nano Banana images billed to your Google Cloud account. A Vertex API key covers Gemini models only, so Imagen and Veo still use the Gemini API key |
| **Local brain (Ollama)** | No Claude key? The agent, research, scripts and hooks run on a local open model (default `qwen3:8b`: `ollama pull qwen3:8b`). Add a free **Tavily** (or Brave) key for live web results |
| **No keys? Free by default** | With nothing connected, images are made with ComfyUI on your PC (Comfy Desktop is found and started by itself, sharing the models of any other ComfyUI), and with ComfyUI present Robin installs Ollama + `qwen3:8b` in the background as the brain. Each connection has a **Disconnect** button |
| **OpenAI** | GPT Image, Sora 2 videos with audio, TTS voices and GPT text |
| **fal.ai** | Kling, Seedance, Wan, Hailuo, FLUX, Seedream, lip-sync and talking avatars |
| **Replicate** | Any public model: type `replicate:owner/name` as a custom model |
| **ElevenLabs** | Premium voices for lip-sync talking actors |
| **Your GPU (browser)** | Images made right in the browser on your own graphics card with WebGPU. No install, no keys, free and private. |
| **Local** | Ollama (text), Automatic1111/Forge and ComfyUI (images, or video workflows). These are free and run on your own computer. Robin starts ComfyUI and Ollama by itself when you pick them. |

## Make images on your GPU: nothing to install

Open **https://gamerslife1183-bot.github.io/robin-ai/** in Chrome or Edge on a computer with a graphics card, type a prompt and click **Generate on my GPU**. The image model runs inside the browser on your graphics card (WebGPU), so your prompts and pictures never leave your computer.

- The first time, the browser downloads the model once (about 2 GB) and keeps it. After that it starts in a few seconds, offline too.
- About 5 to 30 seconds per picture, depending on your graphics card. 6 GB of graphics memory or more is best. Close games or other AI apps if it runs out of memory.
- Model: LCM-Dreamshaper v7 (MIT) with the Stable Diffusion 1.5 picture decoder (CreativeML OpenRAIL-M). Commercial use is allowed; the OpenRAIL-M use rules apply (nothing illegal, no harming minors, no non-consensual images of real people).
- In the full app this is the **Your GPU** choice in Studio's model list, and pictures go to your Library.

Videos, the Robin agent and the other tools need the Robin app below.

## Use it online

**Open Robin: https://gamerslife1183-bot.github.io/robin-ai/**

The online page is only the interface. When you generate something, the page sends the request to **Robin running on your own computer** (`http://localhost:4477`). Your computer calls the AI providers with your keys and saves the result in your own `data` folder. If Robin isn't running, the page shows the install command and connects by itself once you start it.

- If your browser asks to let the site **access devices on your local network**, choose **Allow**. That is how the page reaches Robin on your PC.
- Chrome, Edge and Firefox work. Safari may block it; use http://localhost:4477 there.
- Robin on your PC only accepts this one website (plus `localhost`). To turn the online page off, start Robin with `ROBIN_ALLOWED_ORIGINS=` (empty). A fork can set its own address there.
- Robin listening on another port? Open `https://gamerslife1183-bot.github.io/robin-ai/?robin=http://localhost:5000`.

## Install (one command)

Robin installs and runs **on your own computer**. Everything you make is generated from your PC with **your own API keys** and saved in a `data` folder on your PC. There is no Robin server in the middle and no tracking. Your account lives in that `data` folder too. Robin only listens on `localhost`, so other devices can't use it.

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.ps1 | iex
```

**macOS / Linux** (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.sh | bash
```

The installer:
1. installs Node.js and ffmpeg if they're missing (Windows, through winget)
2. puts Robin in a `Robin.ai` folder in your home folder
3. starts it at http://localhost:4477

Next time, open it with the **Robin.ai** desktop shortcut (Windows) or `~/Robin.ai/start.sh`. Run the install command again to update. Your keys, media and chats are kept.

**Or install by hand:** download this repo, install **Node.js 20+**, then double-click `start.bat` (Windows) or run `./start.sh` (macOS/Linux).

### First run

Robin first asks you to **create your account** (name, email, password). You become the owner. Then open **Settings**, paste the API keys you have, and press **Test** for each one. You don't need every key: Robin uses whatever you connect.
- The fastest full setup is **Anthropic + Google**: Claude writes, Nano Banana makes the images and Veo makes talking videos with voice.
- Add **fal.ai** for Kling, Seedance and lip-sync.
- For **fully offline, free** generation, pick **Your GPU** (runs in the browser), or install Ollama or ComfyUI and pick the *Local* models. Robin starts ComfyUI by itself when it finds it in your user folder (`ComfyUI` or `ComfyUI_windows_portable`); for any other place, set *Settings → Local → ComfyUI folder*.

Your keys stay in `data/config.json` on your PC. Robin sends each one only to that provider's own API.

## Accounts and Sign in with Google

Robin has real accounts: email and password, or **Continue with Google**. Click your picture at the bottom of the left bar to open **Account & team**.

- **Roles.** The first account is the **owner**. **Admins** can also manage keys and the team. **Members** can use every tool but never see API keys.
- **Inviting people.** Type their email, pick a role, press **Invite**. They sign in with Google or create a password using that email. You can also let in anyone with an email at your domain (for example `@yourcompany.com`), or anyone at all.
- **Sign in with Google works out of the box** on a local Robin (`http://localhost:4477`) and on the online page, using Robin's built-in Google sign-in. Nothing to set up. If Robin runs on a server or another port, make your own free **Web application** client in Google Cloud Console (steps in *Account & team → Sign-in settings*, choose *My own Google Client ID*), add your address as an **Authorized JavaScript origin**, and paste the Client ID; a server can set `GOOGLE_CLIENT_ID` instead. No client secret is needed. Robin checks every Google sign-in against Google's signing keys, the Client ID and a verified email. You can also turn Google sign-in off there.
- **Forgot your password?** The owner or an admin can reset teammates' passwords in *Account & team*. If you're the owner, run `npm run reset-password -- you@example.com` in the Robin folder. It prints a one-time password, and Robin asks for a new one after you sign in with it.
- **Security.** Passwords are stored as scrypt hashes, sign-ins last 30 days (**Sign out everywhere** ends them all), and repeated wrong tries are locked out for 15 minutes. On the online page, Robin on your PC hands the page its own sign-in token, and image links carry a read-only token.
- **Only you on this PC?** The owner can turn off *Require sign-in on this computer*. Robin then opens without the sign-in screen, as before.
- Robin on your PC is reachable only from that PC. To give teammates logins from anywhere, run Robin on a server ([DEPLOY.md](DEPLOY.md)).
- Claude Desktop and Claude Code on the same PC keep working without a token.

## Back up your data to Firebase (optional, free)

Robin keeps its data in `data/` on your computer. To also keep it in your own Firebase project, so it survives a reinstall and moves to a new computer:

1. In the [Firebase console](https://console.firebase.google.com/), add Firebase to a Google Cloud project and create a **Firestore** database (production mode: nothing can read it except Robin's key).
2. **Project settings → Service accounts → Generate new private key.** Move the downloaded `.json` file into a folder named `.robin` in your user folder (`C:\Users\you\.robin` on Windows, `~/.robin` on Mac/Linux). Never put it in the Robin folder or on GitHub.
3. Restart Robin. The start-up log says `Firebase backup: on`, and *Settings → Firebase backup* shows when it last saved.

Accounts, sign-in settings, API keys, brands, scripts, chats and history are copied to Firestore a few seconds after each change. When Robin starts with the same key on another computer, it restores them first. Images and videos stay on the computer that made them (Firebase file storage needs a paid plan). Set `ROBIN_FIREBASE_KEY=path\to\key.json` to keep the key somewhere else, or `ROBIN_FIREBASE=off` to turn the backup off.

## Features

- **Robin Agent**: chat with Claude. It plans the campaign, writes hooks and scripts, and calls the tools itself (generate image, edit, product-in-hand, video, talking actor). It can also see images you attach.
- **Studio**: every image and video model in one place. Choose the aspect ratio, number of images and up to 4 reference images (or a start frame for video). ✨ Enhance turns a rough idea into a detailed prompt.
- **Talking Actors**: an actor photo plus your script becomes a selfie-style UGC video. There are two modes:
  - **Native voice**: Veo or Sora speak each ~8 s line, and ffmpeg stitches the clips.
  - **Voice + lip-sync**: OpenAI or ElevenLabs reads the script, then a fal lip-sync or avatar model animates the actor.
- **Product in Hand**: your exact product, held, used, unboxed or shown in close-up by a creator. Keep the same actor across shots. Press ▶ Animate on any shot to turn it into a video.
- **AI Actors**: cast realistic creators by traits, or upload your own photo. Saved actors can be reused anywhere.
- **Magic Editor**: change the background, lighting, outfit or framing with a text instruction, keeping the person and product the same.
- **Lookalike**: recreates the setting, pose and camera of a reference photo with a new person, or with your own actor.
- **Script Lab**: UGC scripts with [emotion] tags, hooks, CTA, B-roll and captions in 12 formats. One click sends a script to Talking Actors.
- **CopyLab**: upload a winning ad (or paste a YouTube link) to get its transcript, hook, scene breakdown and why it works. Then remake it for your brand and generate each scene.
- **Flows**: chain steps (text → image → edit → video → voice → lip-sync) into a pipeline you can save and run again. Three templates are included.
- **Brand Brain**: save your product, audience, tone, benefits, offer and words to avoid. Every Claude prompt uses the active brand.
- **Library**: everything you generate is saved locally in `data/media`. You can preview, download, delete or stitch videos together.

## Notes

- **Your keys** are saved only in `data/config.json` on this computer. Each key is sent only to its own provider. The server listens on `127.0.0.1`, so other devices can't reach it.
- **Costs**: every generation is billed by the provider you choose, and video costs the most. Check prices on each provider's dashboard.
- **New models**: model names change often. Choose **Custom model id…** in any model menu to use a new one, for example `fal:fal-ai/kling-video/v2.5-turbo/pro/text-to-video` or `google:veo-3.1-generate-preview`.
- **CopyLab uploads** go to Gemini inline, so a video must be ≤ ~19 MB. YouTube links have no size limit.
- **Claude refusals**: Claude requests use a server-side fallback, so a request Claude's safety filter refuses is retried on a fallback model.

## More tools

| Area | Tool | Runs on |
|---|---|---|
| Create | **Scene Builder**: one idea → Claude storyboard → keyframes with the same actor/product → animated, stitched video | Claude + any image/video model |
| Create | **Switch Actor**: swap the person in a video and keep the motion and voice | fal.ai (Wan Animate) |
| Edit | **Editor**: timeline with clips, trims, text overlays, music and captions → MP4 | ffmpeg (local) |
| Edit | **Sound**: voiceover, sound effects, music, auto-sound for silent clips, mixing | OpenAI / ElevenLabs / fal.ai / ffmpeg |
| Edit | **Dubbing**: transcribe → translate → new voice → lip-sync | OpenAI + Claude + TTS + fal.ai |
| Edit | **Enhance**: upscale images or videos, remove backgrounds, burn captions | fal.ai / OpenAI + ffmpeg |
| Research | **Discover**, **Radar**, **X-ray**, **Review Miner**: live web research on trends, competitors and reviews | Claude with web search |
| Workspace | **Memory & Skills**: facts Robin always remembers, plus reusable `/skill` recipes for the agent | local |
| Workspace | **Usage**: estimated spend by provider and model | local |

## Use Robin from Claude (MCP connector)

While Robin is running, it serves an MCP endpoint at `http://localhost:4477/mcp`.

- Claude Code: `claude mcp add --transport http robin http://localhost:4477/mcp`
- Claude Desktop: see the app's **Connect Claude** page for the config snippet. This needs Node.js.

## Even more tools

| Page | What it does |
|---|---|
| **Ad Formats** | Ready-made briefs (micro-drama, podcast clip, 3D story, sitcom, whiteboard, jingle…) - pick one and Robin plans it in chat. |
| **Flows (canvas)** | Drag-and-connect nodes: Media, Prompt, Claude text, Image, Image edit, Video, Voice, Lip-sync. "Build with Robin" designs a flow from a sentence. Run all or one branch (▶ on a node). The old linear flows are now **Recipes**. |
| **Actor Blasts** | Cast a batch of actors from traits, put one actor in many scenes (with your product), or clone any photo with your people/product. |
| **Carousels** | Topic → 5-10 slides (1080×1350) + caption. Text looks render free with ffmpeg; the photo look generates backgrounds. |
| **Video Tools** | Extend a video (continues from the last frame), merge clips, remove video background. |
| **Ad Finder** | Ads running now for a keyword/brand on Meta/TikTok/Instagram/YouTube, why they work, and ideas for you (Claude web search). |
| **Studio** | Start *and* end frame for video (Veo, Kling, Seedance…), more aspect ratios and lengths. |
| **Talking Actors → Your recording** | Your own voice re-voiced with ElevenLabs (voice changer), or any audio as-is, driving OmniHuman / InfiniTalk / Kling avatars. |
| **Editor** | **Auto-edit** builds a rough cut from your clips; type a note ("cut the intro to 1.5s, captions in yellow") and Robin applies it. |
| **Lookalike** | Optional product slot - the product is swapped into the recreated scene. |

## Run it on a server

See [DEPLOY.md](DEPLOY.md): a free Oracle Cloud VM, HTTPS, accounts with Google sign-in and a secret token for Claude, set up with one command (`deploy/deploy.ps1`).

## License

[MIT](LICENSE): free to use, change and share. Keep the copyright notice in copies.
