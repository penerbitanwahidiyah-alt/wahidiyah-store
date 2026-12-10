#!/usr/bin/env python3
"""Tahap 2: kartu metrik gelap, grafik dua warna, kartu section membulat.
Pakai: python3 apply-dashboard.py [root-repo]   (idempotent, lapor OK/SKIP)"""
import re, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
web = root / "apps/web/src"

def edit(path, steps, label):
    p = web / path
    if not p.exists():
        print(f"SKIP  {label}: {path} tidak ada"); return
    s = p.read_text(encoding="utf-8"); orig = s
    for old, new, count in steps:
        if new in s and old not in s:
            continue  # sudah diterapkan
        n = s.count(old)
        if n != count:
            print(f"SKIP  {label}: pola ditemukan {n}x (diharapkan {count}x): {old[:50]!r}")
            return
        s = s.replace(old, new)
    if s == orig: print(f"SKIP  {label}: sudah diterapkan")
    else: p.write_text(s, encoding="utf-8"); print(f"OK    {label}")

edit("components/ui/Card.tsx", [
    ("  note?: string;\n}", "  note?: string;\n  /** 'dark' = kartu sorotan (Graphite) seperti referensi desain. */\n  tone?: 'default' | 'dark';\n}", 1),
    ("({ label, value, note }: MetricCardProps)", "({ label, value, note, tone = 'default' }: MetricCardProps)", 1),
    ('<Card className="motion-fade-in">',
     "<Card\n      className={\n        tone === 'dark'\n          ? 'motion-fade-in sidebar-dark border-transparent'\n          : 'motion-fade-in'\n      }\n    >", 1),
], "MetricCard: tone 'dark'")

edit("features/dashboard/DashboardPage.tsx", [
    ('<MetricCard\n              label="Penjualan"', '<MetricCard\n              tone="dark"\n              label="Penjualan"', 1),
    ('fill="var(--primary)"',
     "fill={d.total === max ? 'var(--primary)' : '#858585'}", 1),
    ('className="rounded-lg border border-border bg-surface p-5"',
     'className="rounded-xl border border-border bg-surface p-6"', 2),
    ('<section aria-label="Transaksi terbaru" className="mt-6">',
     '<section\n            aria-label="Transaksi terbaru"\n            className="mt-6 rounded-xl border border-border bg-surface p-6"\n          >', 1),
], "Dashboard: kartu gelap, grafik dua warna, section membulat")
print("\nLalu: pnpm format && pnpm typecheck && pnpm lint && pnpm test")
