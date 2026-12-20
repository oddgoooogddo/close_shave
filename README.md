# CLOSE SHAVE

A mobile-first, zero-dependency WebGL2 tactile organic grooming game inspired by modernist organic sculpture and 3D rotation puzzles.

## Features

- **6 Escalating Abstract Sculptures** (*The Peach*, *Twin Pebbles*, *The Bonnet*, *The Orchid*, *The Saddle*, *Grand Amalgam*) with diverse skin tones (apricot-porcelain through velvet espresso) and hair types/colors (honey blonde fuzz, brunette, copper ginger waves, golden blonde, fiery auburn curls, and variegated honey-auburn ringlets).
- **Dual-Control-Point Multi-Touch + Desktop Input**:
  - **Rotate Control (Left Pad / Canvas Drag):** Trackball orbit with rotational inertia that excites soft-body jelly wobble.
  - **Razor Control (Right Pad / Right-Drag or Shift-Drag):** Hovers safely above skin on touchdown, engages smoothly on stroke pull, and supports simultaneous two-thumb **lathe shaving** (hold blade steady while rotating the sculpture beneath it, or hold `Space` on desktop).
  - **Foam (`F`) & Water Rinse (`R`):** Coat the facing side with translucent whipped shaving foam and glistening water to soften coarse curls, calm soft-body drag, slash razor-burn risk, and carve crisp bare tracks right through the lather. Tap **RINSE** to flick clogged hair off the blades and mist fresh water.
- **Zero-Blood Visual & Audio Feedback:** Flushed pink goosebump razor burn for sloppy dry strokes; crinkled 3D white squares of toilet paper slapped onto nicked domes; 100% procedural WebAudio sound effects.

## Local Preview

```bash
cd 06_close_shave
python3 -m http.server 8080
```

Open `http://localhost:8080` on desktop or your local network IP on a phone.

## Deploying Pseudonymously to `github.io` (or Static Hosts)

`06_close_shave/` contains zero build dependencies and zero personal identifiers. To publish pseudonymously without leaking your primary git identity:

1. **Create a dedicated pseudonymous GitHub account** (with a separate email, or enable *"Keep my email addresses private"* in GitHub Settings → Emails and use the `<id>+<handle>@users.noreply.github.com` address).
2. **Initialize a fresh git repo inside a copy of `06_close_shave/` and override the repo-local git author BEFORE making your first commit:**
   ```bash
   git init -b main
   git config user.name "your-pseudonym"
   git config user.email "your-pseudonym@users.noreply.github.com"
   git add .
   git commit -m "Initial release"
   ```
3. Push to `https://github.com/<your-pseudonym>/<repo>.git` (authenticate via a separate SSH key or fresh token for that account) and enable **Settings → Pages → Deploy from a branch (`main` / root)**.
4. *(Alternative — zero git history)* Drag-and-drop the `06_close_shave/` folder directly onto **Cloudflare Pages Direct Upload**, **Netlify Drop**, or **Neocities** under a pseudonymous account.
