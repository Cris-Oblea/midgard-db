// PreToolUse hook (Bash / PowerShell): blocks any command that would start the game. CLAUDE.md rule 4:
// MidgardSurvivors.exe runs the autoloads (Epic login) and rewrites profile.json, even with --script.
let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  let cmd = "";
  try { cmd = String((JSON.parse(input).tool_input || {}).command || ""); } catch { process.exit(0); }
  if (/midgardsurvivors(\.exe)?["'\s]/i.test(cmd + " ") && !/\.pck/i.test(cmd)) {
    process.stderr.write("Blocked: this would start MidgardSurvivors.exe (it logs into Epic and rewrites profile.json). Read the decompiled scripts in midgard-db/src instead.\n");
    process.exit(2);
  }
  process.exit(0);
});
