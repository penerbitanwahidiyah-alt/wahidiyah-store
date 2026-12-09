#!/usr/bin/env python3
"""Terapkan palet monokrom (Obsidian/Graphite/Soft White) ke apps/web.
Pakai:  python3 apply-palette.py [root-repo]   (default: direktori sekarang)
Aman dijalankan ulang (idempotent). Setiap langkah melapor OK / SKIP."""
import re, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
web = root / "apps/web/src"

def edit(path, fn, label):
    p = web / path
    if not p.exists():
        print(f"SKIP  {label}: {path} tidak ada"); return
    old = p.read_text(encoding="utf-8"); new = fn(old)
    if new == old:
        print(f"SKIP  {label}: tidak ada perubahan (sudah diterapkan / pola tidak cocok)")
    else:
        p.write_text(new, encoding="utf-8"); print(f"OK    {label}")

TOKENS = {  # token -> palet
    "bg": "#F5F5F3", "surface": "#FFFFFF", "surface-2": "#EDEDEB",
    "border": "#D9D9D7", "border-strong": "#B5B5B5",
    "text": "#0A0A0A", "text-muted": "#555555",
    "primary": "#0A0A0A", "primary-fg": "#FFFFFF",
}
SIDEBAR = """
/* --- Palet monokrom: sidebar gelap (Graphite) ---
   Semua kelas bertoken di dalam .sidebar-dark otomatis ikut gelap. */
.sidebar-dark {
  --bg: #171717;
  --surface: #171717;
  --surface-2: #2E2E2E;
  --border: #2E2E2E;
  --border-strong: #555555;
  --text: #FFFFFF;
  --text-muted: #B5B5B5;
  --primary: #FFFFFF;
  --primary-fg: #0A0A0A;
  background-color: #171717;
  color: #FFFFFF;
}
"""
def css(s):
    for k, v in TOKENS.items():
        s = re.sub(rf"(--{re.escape(k)}\s*:\s*)#[0-9a-fA-F]{{3,8}}", rf"\g<1>{v}", s, count=1)
    if ".sidebar-dark" not in s:
        s = s.rstrip() + "\n" + SIDEBAR
    return s
edit("styles/index.css", css, "token warna + sidebar gelap")

def shell(s):
    def aside(m):
        t = m.group(0)
        t = t.replace("bg-surface/80", "bg-surface sidebar-dark").replace("backdrop-blur", "").replace("  ", " ")
        return t
    return re.sub(r"<aside[^>]*>", aside, s, count=1)
edit("app/AppShell.tsx", shell, "AppShell: sidebar gelap")

edit("components/ui/Card.tsx",
     lambda s: s.replace("rounded-lg border border-border bg-surface p-5 shadow-sm",
                         "rounded-xl border border-border bg-surface p-6 shadow-sm"),
     "Card: radius 24px")
edit("components/ui/Button.tsx",
     lambda s: re.sub(r"\brounded-md\b", "rounded-full", s, count=1),
     "Button: pill")
print("\nSelanjutnya: pnpm typecheck && pnpm lint && pnpm format:check && pnpm test")
