#!/usr/bin/env python3
"""Tahap 5: halaman Masuk split-layout (panel Graphite + form). Idempotent, lapor OK/SKIP.
Pakai: python3 apply-login.py [root-repo]"""
import sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
p = root / "apps/web/src/features/auth/LoginPage.tsx"

PANEL = """    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="sidebar-dark hidden flex-col justify-between p-12 lg:flex">
        <p className="text-h3">Wahidiyah Store</p>
        <div>
          <p className="mb-4 text-caption uppercase tracking-wide text-ink-muted">
            Sistem kasir digital
          </p>
          <p className="text-5xl font-semibold leading-tight">
            Kelola toko.
            <br />
            Lebih mudah.
          </p>
          <p className="mt-4 max-w-md text-body-lg text-ink-muted">
            Solusi sederhana untuk membantu mengelola penjualan, produk, dan persediaan toko dalam
            satu sistem.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {[
              'Pengelolaan penjualan lebih praktis',
              'Pemantauan stok barang lebih mudah',
              'Data tersusun berdasarkan organisasi',
            ].map((t) => (
              <li key={t} className="flex items-center gap-3 text-body">
                <CircleCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-caption text-ink-muted">Sistem Manajemen Penjualan</p>
      </section>
      <div className="flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-center text-h1 lg:hidden">Wahidiyah Store</h1>"""

OLD_OPEN = """    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-center text-h1">Wahidiyah Store</h1>"""

STEPS = [
    ("import { useState } from 'react';", "import { CircleCheck } from 'lucide-react';\nimport { useState } from 'react';", 1),
    (OLD_OPEN, PANEL, 1),
    ("      </div>\n    </main>", "      </div>\n      </div>\n    </main>", 1),
]
if not p.exists(): sys.exit(f"SKIP  {p} tidak ada")
s = p.read_text(encoding="utf-8")
if "sidebar-dark" in s: sys.exit("SKIP  sudah diterapkan")
for old, new, c in STEPS:
    n = s.count(old)
    if n != c: sys.exit(f"SKIP  pola {n}x (diharapkan {c}x): {old[:60]!r} -- tidak ada yang diubah")
    s = s.replace(old, new)
p.write_text(s, encoding="utf-8"); print("OK    LoginPage: panel gelap + form")
print("\nLalu: pnpm format && pnpm typecheck && pnpm --filter @wahidiyah/web test src/features/auth src/app")
