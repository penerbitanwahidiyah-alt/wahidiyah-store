#!/usr/bin/env python3
"""Tahap 4: pola dashboard referensi (hero sambutan + grid 'Akses cepat') pada DashboardPage.
Jalankan SETELAH apply-dashboard.py. Idempotent, lapor OK/SKIP.
Pakai: python3 apply-dashboard2.py [root-repo]"""
import sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
p = root / "apps/web/src/features/dashboard/DashboardPage.tsx"

QUICK = """          {quickMenus.length > 0 ? (
            <section
              aria-label="Akses cepat"
              className="mt-6 rounded-xl border border-border bg-surface p-6"
            >
              <h2 className="text-h3">Akses cepat</h2>
              <p className="mb-4 text-caption text-ink-muted">Pilih menu untuk mulai bekerja</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {quickMenus.map((m) => {
                  const Icon = m.icon;
                  return (
                    <Link
                      key={m.path}
                      to={m.path}
                      className="flex items-center gap-3 rounded-xl border border-border bg-bg p-4 transition-colors duration-fast ease-soft hover:border-border-strong hover:bg-surface-2"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="text-body font-medium">Buka {m.label}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

"""
STEPS = [
    ("import { formatIDR } from '@wahidiyah/shared';",
     "import { formatIDR, visibleMenus } from '@wahidiyah/shared';", 1),
    ("import { useAuth } from '../../app/auth/AuthContext';",
     "import { useAuth } from '../../app/auth/AuthContext';\nimport { MENU } from '../../app/menu';", 1),
    ("  const org = context?.memberships.find((m) => m.organization_id === orgId);\n",
     "  const org = context?.memberships.find((m) => m.organization_id === orgId);\n"
     "  const quickMenus = context\n"
     "    ? visibleMenus(context, orgId)\n"
     "        .map((id) => MENU[id])\n"
     "        .filter((m) => m.path !== '/dashboard')\n"
     "    : [];\n", 1),
    ('<div className="mb-6 flex flex-wrap items-center justify-between gap-3">',
     '<div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-6">', 1),
    ('          <h1 className="text-h1">Dashboard</h1>',
     '          <p className="mb-1 text-caption uppercase tracking-wide text-ink-muted">Ringkasan toko</p>\n'
     '          <h1 className="text-h1">Dashboard</h1>', 1),
    ('          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">',
     QUICK + '          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">', 1),
]
if not p.exists(): sys.exit(f"SKIP  {p} tidak ada")
s = p.read_text(encoding="utf-8"); orig = s
if "quickMenus" in s: sys.exit("SKIP  sudah diterapkan")
for old, new, c in STEPS:
    n = s.count(old)
    if n != c: sys.exit(f"SKIP  pola {n}x (diharapkan {c}x): {old[:60]!r}  -- tidak ada yang diubah")
    s = s.replace(old, new)
if s == orig: print("SKIP  sudah diterapkan")
else: p.write_text(s, encoding="utf-8"); print("OK    DashboardPage: hero + Akses cepat")
print("\nLalu: pnpm format && pnpm typecheck && pnpm --filter @wahidiyah/web test src/features/dashboard src/app")
