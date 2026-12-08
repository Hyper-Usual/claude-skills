# The Video Desk pane (a Claude mod), packaged per person

Source: `${CLAUDE_PLUGIN_ROOT}/engine/desk-mod/shortform-desk/` (a mod: `hooks/hooks.json` lists `modules`).
Its code reads `~/shortform-editor` through absolute paths written as `__HOME__`.

1. Get the person's home folder from the Mac (`echo $HOME`).
2. Copy the mod folder into the workspace and replace every `__HOME__` with that path
   (`grep -rl __HOME__ . | xargs sed -i "s#__HOME__#$H#g"`). Check none is left.
3. Load the `plugin-authoring` skill and follow its "Packaging a mod in a chat" steps for this folder (they scan for
   keys first). Name the file `shortform-desk.plugin`.
4. Send it with SendUserFile and say in one line that they can add it from the file card; once added, the desk opens as
   a pane. If plugin-authoring isn't listed, say the pane isn't available here and point them to Studio instead
   (`sf studio --open`).
