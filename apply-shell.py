#!/usr/bin/env python3
"""Tahap 3: AppShell ala referensi (sidebar gelap penuh tinggi, menu aktif berbentuk pil putih,
chip akun di bawah, header menyatu dengan latar). Idempotent, lapor OK/SKIP.
Pakai: python3 apply-shell.py [root-repo]"""
import sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
p = root / "apps/web/src/app/AppShell.tsx"

CHIP = """          <div className="mt-4 flex items-center gap-3 rounded-full bg-surface-2 p-2 pr-4">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-body font-medium text-primary-fg"
            >
              {context.profile.full_name.charAt(0).toUpperCase()}
            </span>
            <span className="truncate text-caption text-ink-muted">Akun aktif</span>
          </div>
        </aside>"""

STEPS = [
    ('className="w-60 shrink-0 border-r border-border bg-surface sidebar-dark p-4 "',
     'className="sticky top-0 flex h-screen w-64 shrink-0 flex-col bg-surface sidebar-dark p-4"'),
    ('<nav aria-label="Navigasi utama" className="flex flex-col gap-1">',
     '<nav aria-label="Navigasi utama" className="flex flex-1 flex-col gap-1 overflow-y-auto">'),
    ("'flex h-10 items-center gap-3 rounded-md px-3 text-body'",
     "'flex h-10 items-center gap-3 rounded-full px-4 text-body'"),
    ("? 'bg-surface-2 font-medium text-ink'", "? 'bg-primary font-medium text-primary-fg'"),
    ('border-b border-border bg-surface/80 px-6 backdrop-blur"', 'border-b border-border bg-bg px-6"'),
]
if not p.exists():
    sys.exit(f"SKIP  {p} tidak ada")
s = p.read_text(encoding="utf-8"); orig = s
for old, new in STEPS:
    if old in s: s = s.replace(old, new, 1)
    elif new not in s: print(f"SKIP  pola tidak ditemukan: {old[:55]!r}")
if "Akun aktif" not in s:
    if s.count("        </aside>") == 1: s = s.replace("        </aside>", CHIP)
    else: print("SKIP  penutup </aside> tidak ditemukan tepat 1x")
if s != orig: p.write_text(s, encoding="utf-8"); print("OK    AppShell diperbarui")
else: print("SKIP  tidak ada perubahan")
print("\nLalu: pnpm format && pnpm typecheck && pnpm lint && pnpm --filter web test")
