#!/usr/bin/env python3
"""Perbaiki dialog 'Pengeluaran Baru' yang meluap ke samping. Idempotent.
Pakai: python3 apply-dialog.py [root-repo]"""
import sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
web = root / "apps/web/src"
SEL = 'className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"'

def edit(path, steps, label):
    p = web / path
    if not p.exists(): print(f"SKIP  {label}: {path} tidak ada"); return
    s = p.read_text(encoding="utf-8"); orig = s
    for old, new, count in steps:
        if new in s and old not in s: continue
        n = s.count(old)
        if n != count:
            print(f"SKIP  {label}: pola {n}x (diharapkan {count}x): {old[:55]!r}"); return
        s = s.replace(old, new)
    if s == orig: print(f"SKIP  {label}: sudah diterapkan")
    else: p.write_text(s, encoding="utf-8"); print(f"OK    {label}")

edit("components/ui/Dialog.tsx", [
    ("'rounded-lg border border-border bg-surface p-6 shadow-lg backdrop:bg-black/40'",
     "'rounded-xl border border-border bg-surface p-6 shadow-lg backdrop:bg-black/40'", 1),
    ("wide ? 'w-[640px]' : 'w-[480px]'", "wide ? 'w-[760px]' : 'w-[480px]'", 1),
], "Dialog: lebih lebar + radius 24px")

edit("features/finance/ExpenseFormPage.tsx", [
    ("sm:grid-cols-[1fr_200px_auto]", "sm:grid-cols-[minmax(0,1fr)_200px_auto]", 1),
    (SEL, SEL.replace('h-10 ', 'h-10 w-full min-w-0 '), 2),
    ('className="flex flex-col gap-3 rounded-md border border-border p-4"',
     'className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-4"', 1),
], "Form pengeluaran: kolom tidak meluap")
print("\nLalu: pnpm format && pnpm --filter @wahidiyah/web test src/features/finance/ExpensesPage.test.tsx")
