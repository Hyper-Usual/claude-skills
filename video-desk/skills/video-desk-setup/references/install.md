# Getting the engine onto the Mac

The plugin's `engine/` folder holds `install.sh` and `video-desk-engine.tar.gz` (~20 MB). They must end up together in
one folder on the Mac, e.g. `~/.video-desk/install/`.

**A desktop session** (Desktop Commander can see the plugin folder): find it with
`ls -d ~/Library/Application\ Support/Claude/**/video-desk/engine(N) 2>/dev/null | head -1` (zsh) or from
`${CLAUDE_PLUGIN_ROOT}` if your environment shows it; then `mkdir -p ~/.video-desk/install && cp <that>/* ~/.video-desk/install/`.

**A cloud session linked to the Mac** (the plugin is in the cloud workspace):
1. Make the library folder on the Mac first (`mkdir -p "<library>"` via Desktop Commander).
2. Ask for access to exactly that folder (device_request_folder_access with the library path; say why).
3. Copy `${CLAUDE_PLUGIN_ROOT}/engine/install.sh` and `video-desk-engine.tar.gz` to `/mnt/user-data/outputs/`, then
   device_commit_files them to `<library>/.video-desk-install/`.
4. On the Mac: `mkdir -p ~/.video-desk/install && mv "<library>/.video-desk-install/"* ~/.video-desk/install/`.

Then always run it as `zsh ~/.video-desk/install/install.sh <step>`.

Python packages (`install.sh python`): numpy scipy pillow opencv-python-headless soundfile fonttools certifi requests
pyyaml playwright yt-dlp mlx-whisper torch torchaudio, in `~/.podcast-venv` (Python 3.12). torch is the big one.

Optional CLIs the person installs themselves if they want those features: `claude` (Claude Code: the hourly autopilot)
and `codex` (HD thumbnails). The engine works without both.
