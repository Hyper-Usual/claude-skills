#!/bin/zsh
# Video Desk installer (macOS, Apple silicon). Run by the video-desk-setup skill, one step at a time:
#   install.sh check                     what's installed / missing (changes nothing)
#   install.sh engine <library>          unpack ~/shortform-editor + ~/podcast-editor, point them at <library>, git init
#   install.sh brew                      brew install ffmpeg python@3.12 node (only what's missing)
#   install.sh python                    ~/.podcast-venv with the engine's Python packages + Playwright's Chromium
#   install.sh path                      put `sf` on PATH (a line in ~/.zprofile)
#   install.sh folders <library> <Company> <types>   make To Edit/<Company>/{Reels,Podcasts,Long Form}, Ready, Brands/<Company>
#   install.sh recordly                  download the latest Recordly release into /Applications (optional)
#   install.sh verify                    syntax-check the engine and run `sf brand`
# Never overwrites an existing ~/shortform-editor or ~/podcast-editor.
set -u
HERE=${0:A:h}
SF=~/shortform-editor; PE=~/podcast-editor; VENV=~/.podcast-venv
PKGS=(numpy scipy pillow opencv-python-headless soundfile fonttools certifi requests pyyaml playwright yt-dlp mlx-whisper torch torchaudio)
ok() { print -- "ok   $*"; }; no() { print -- "MISS $*"; }

case ${1:-check} in
check)
  [[ $(uname -s) == Darwin ]] && ok "macOS $(sw_vers -productVersion)" || no "not a Mac: the engine needs macOS"
  [[ $(uname -m) == arm64 ]] && ok "Apple silicon" || no "Apple silicon (M1 or later): Whisper runs on mlx"
  command -v brew >/dev/null && ok "Homebrew" || no "Homebrew (https://brew.sh)"
  for c in ffmpeg ffprobe ffplay node git; do command -v $c >/dev/null && ok "$c" || no "$c"; done
  { command -v python3.12 >/dev/null || [[ -x /opt/homebrew/bin/python3.12 ]]; } && ok "python3.12" || no "python3.12"
  xcrun --find swiftc >/dev/null 2>&1 && ok "swiftc (Xcode command line tools)" || no "Xcode command line tools: xcode-select --install"
  [[ -x $VENV/bin/python ]] && ok "venv $VENV" || no "venv $VENV"
  [[ -d $SF ]] && ok "engine $SF (already installed)" || no "engine $SF"
  [[ -d $PE ]] && ok "podcast editor $PE (already installed)" || no "podcast editor $PE"
  command -v claude >/dev/null && ok "claude CLI (autopilot)" || no "claude CLI (optional: the hourly autopilot)"
  command -v codex >/dev/null && ok "codex CLI (HD thumbnails)" || no "codex CLI (optional: HD thumbnails)"
  [[ -d /Applications/Recordly.app ]] && ok "Recordly" || no "Recordly (optional: screen b-roll)"
  [[ -f ~/.video-desk/config.json ]] && ok "config ~/.video-desk/config.json" || no "config ~/.video-desk/config.json"
  ;;
engine)
  LIB=${2:?usage: install.sh engine <library>}; LIB=${LIB/#\~/$HOME}
  for d in $SF $PE; do [[ -e $d ]] && { print "STOP: $d already exists; not touching it"; exit 3; }; done
  tar -xzf $HERE/video-desk-engine.tar.gz -C ~ || exit 1
  # this Mac's home and library into the text files that need a literal path
  grep -rIl -e __HOME__ -e __LIB__ -e __BRAIN__ $SF $PE 2>/dev/null | while read -r f; do
    LC_ALL=C sed -i '' -e "s#__HOME__#$HOME#g" -e "s#__LIB__#$LIB#g" -e "s#__BRAIN__#$HOME/Documents/Second Brain/Companies#g" "$f"; done
  chmod +x $SF/sf $SF/bin/* $PE/*.sh 2>/dev/null
  mkdir -p $SF/dash $SF/desk/db $SF/_scratch $SF/_test $SF/review $SF/dashboard/data $SF/motion/library
  (cd $SF && git init -q && git add -A && git -c user.name="Video Desk" -c user.email=setup@video-desk.local commit -qm "Video Desk installed" && ok "engine at $SF (git initialised)")
  ok "podcast editor at $PE"
  ;;
brew)
  command -v brew >/dev/null || { print "STOP: install Homebrew first (https://brew.sh)"; exit 2; }
  want=(); for c in ffmpeg node git; do command -v $c >/dev/null || want+=$c; done
  command -v python3.12 >/dev/null || [[ -x /opt/homebrew/bin/python3.12 ]] || want+=python@3.12
  (( ${#want} )) && brew install $want || ok "nothing to install"
  ;;
python)
  PY=$(command -v python3.12 || print /opt/homebrew/bin/python3.12)
  [[ -x $VENV/bin/python ]] || $PY -m venv $VENV || exit 1
  $VENV/bin/python -m pip install -q --upgrade pip && $VENV/bin/python -m pip install -q $PKGS || exit 1
  $VENV/bin/python -m playwright install chromium >/dev/null && ok "Playwright Chromium"
  ok "venv $VENV: $($VENV/bin/python -c 'import mlx_whisper, cv2, torch, playwright; print("imports fine")')"
  ;;
path)
  grep -q 'shortform-editor' ~/.zprofile 2>/dev/null || print 'export PATH="$HOME/shortform-editor:$PATH"   # Video Desk: sf' >> ~/.zprofile
  ok "sf on PATH in new terminals (~/.zprofile)"
  ;;
folders)
  LIB=${2:?}; CO=${3:?}; TYPES=${4:-reels,podcasts,longform}; LIB=${LIB/#\~/$HOME}
  mkdir -p "$LIB/To Edit/$CO" "$LIB/Ready" "$LIB/Brands/$CO/Guidelines" "$LIB/Brands/$CO/Inspiration"
  [[ $TYPES == *reels* ]] && mkdir -p "$LIB/To Edit/$CO/Reels"
  [[ $TYPES == *podcasts* ]] && mkdir -p "$LIB/To Edit/$CO/Podcasts"
  [[ $TYPES == *longform* ]] && mkdir -p "$LIB/To Edit/$CO/Long Form"
  ok "$LIB/To Edit/$CO: $(ls "$LIB/To Edit/$CO" | tr '\n' ' ')"
  ;;
recordly)
  [[ -d /Applications/Recordly.app ]] && { ok "Recordly already installed"; exit 0; }
  T=$(mktemp -d); U=$(curl -fsSL https://api.github.com/repos/webadderallorg/Recordly/releases/latest | grep -o '"browser_download_url": *"[^"]*arm64[^"]*\.dmg"' | head -1 | sed 's/.*"\(http[^"]*\)"/\1/')
  [[ -n $U ]] || { print "STOP: couldn't find the Recordly release; get it from https://github.com/webadderallorg/Recordly/releases"; exit 2; }
  curl -fsSL -o $T/r.dmg "$U" && M=$(hdiutil attach -nobrowse $T/r.dmg | tail -1 | awk -F'\t' '{print $NF}') && cp -R "$M/Recordly.app" /Applications/ && hdiutil detach -quiet "$M" && ok "Recordly installed"
  ;;
verify)
  cd $SF || exit 1
  $VENV/bin/python -m py_compile engine/*.py $PE/*.py && ok "engine compiles"
  ./sf brand && ok "sf runs"
  ;;
*) sed -n 2,12p $0 ;;
esac
