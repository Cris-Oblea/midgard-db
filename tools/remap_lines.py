"""Move every `file.gd:N` citation from one decompiled game version to the next (difflib line match).

python -I tools/remap_lines.py 0.2.14 0.2.15 [--write]
A bare `:N` (or `:N-M`) after a `file.gd:` citation on the same line belongs to that file. A line inside a changed block
maps to the start of the new block and is listed for a manual check; docs/history.md is a frozen log and is left alone.
"""
import difflib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TARGETS = ["builder/engine.js", "builder/library.js", "builder/app.js", "tools/*.js", "tools/*.py", "docs/formulas.md",
           "docs/job_engines.md", "STATUS.md", "README.md", "CLAUDE.md", "BACKLOG.md"]
CITE = re.compile(r"\b([a-z_0-9]+\.gd):(\d+)(?:-(\d+))?|(?<=[\s(`/,]):(\d{2,5})(?:-(\d{2,5}))?\b")


def line_map(old_lines, new_lines):
    """{old line (1-based): (new line, exact)}"""
    out = {}
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False).get_opcodes():
        for k in range(i2 - i1):
            out[i1 + k + 1] = (j1 + k + 1, True) if tag == "equal" else (min(j1 + k, max(j1, j2 - 1)) + 1, False)
    return out


def maps(old, new):
    out = {}
    for p in (ROOT / "src" / old / "scripts").rglob("*.gd"):
        q = ROOT / "src" / new / "scripts" / p.relative_to(ROOT / "src" / old / "scripts")
        if q.exists():
            out[p.name] = line_map(p.read_text(encoding="utf-8").splitlines(), q.read_text(encoding="utf-8").splitlines())
    return out


def remap_line(text, m, where, loose):
    last = None

    def one(f, n):
        if f not in m or int(n) not in m[f]:
            return n
        to, exact = m[f][int(n)]
        if not exact:
            loose.append(f"{where}: {f}:{n} -> {to}")
        return str(to)

    def sub(mt):
        nonlocal last
        f, a, b = (mt.group(1), mt.group(2), mt.group(3)) if mt.group(1) else (last, mt.group(4), mt.group(5))
        if mt.group(1):
            last = f
        if f is None:
            return mt.group(0)
        head = (f + ":") if mt.group(1) else ":"
        return head + one(f, a) + ("-" + one(f, b) if b else "")
    return CITE.sub(sub, text)


def main():
    old, new = sys.argv[1], sys.argv[2]
    m, loose, changed = maps(old, new), [], 0
    for pat in TARGETS:
        for p in sorted(ROOT.glob(pat)):
            if p.name == "remap_lines.py":
                continue
            src = p.read_text(encoding="utf-8")
            lines = src.split("\n")
            out = "\n".join(remap_line(t, m, f"{p.relative_to(ROOT)}:{i + 1}", loose) for i, t in enumerate(lines))
            if out != src:
                changed += 1
                if "--write" in sys.argv:
                    p.write_bytes(out.encode("utf-8"))
    print(f"{changed} files with citations moved; {len(loose)} citations on changed lines (check by hand):")
    print("\n".join(loose))


assert line_map(["a", "b", "c"], ["a", "x", "b", "c"]) == {1: (1, True), 2: (3, True), 3: (4, True)}
if __name__ == "__main__":
    main()
