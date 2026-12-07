import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');
const tailwind = readFileSync(resolve(__dirname, '../../tailwind.config.ts'), 'utf8');

/** Penjaga aturan gerak UI_UX_SPECIFICATION: 120 sampai 200 ms, easing lembut, hanya umpan balik, hormati reduce motion. */
describe('sistem transisi (UI/UX: gerak)', () => {
  it('durasi token berada dalam 120 sampai 200 ms', () => {
    const ms = [...css.matchAll(/--motion-(?:fast|base|slow):\s*(\d+)ms/g)].map((m) =>
      Number(m[1]),
    );
    expect(ms).toHaveLength(3);
    for (const d of ms) {
      expect(d).toBeGreaterThanOrEqual(120);
      expect(d).toBeLessThanOrEqual(200);
    }
    expect(ms).toEqual([...ms].sort((a, b) => a - b)); // fast <= base <= slow
  });

  it('semua deklarasi animation memakai token durasi dan easing lembut (tanpa angka liar, tanpa infinite)', () => {
    const decls = [...css.matchAll(/animation:\s*([^;]+);/g)].map((m) => m[1]!);
    expect(decls.length).toBeGreaterThanOrEqual(6);
    for (const d of decls) {
      expect(d).toMatch(/var\(--motion-(fast|base|slow)\)/);
      expect(d).toMatch(/var\(--ease-soft\)/);
      expect(d).not.toMatch(/infinite/);
    }
  });

  it('keyframes hanya menganimasikan opacity dan transform; keadaan akhir transform: none', () => {
    const frames = [
      ...css.matchAll(/@keyframes\s+(motion-[\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g),
    ];
    expect(frames.map((f) => f[1]).sort()).toEqual([
      'motion-fade-in',
      'motion-pop-in',
      'motion-rise-in',
    ]);
    for (const f of frames) {
      const props = [...f[2]!.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(['opacity', 'transform']).toContain(p);
      const to = /to\s*\{([^}]*)\}/.exec(f[2]!)![1]!;
      expect(to).toMatch(/opacity:\s*1/);
      if (f[1] !== 'motion-fade-in') expect(to).toMatch(/transform:\s*none/);
    }
  });

  it('prefers-reduced-motion mematikan animasi dan transisi untuk semua elemen', () => {
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n {2}\}/.exec(css);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(block![1]).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(block![1]).toMatch(/animation-iteration-count:\s*1\s*!important/);
    expect(block![1]).toMatch(/\*,/);
  });

  it('dialog dan latarnya, serta pesan status/galat, bergerak lewat aturan global', () => {
    expect(css).toMatch(/dialog\[open\]\s*\{[^}]*motion-pop-in/);
    expect(css).toMatch(/dialog\[open\]::backdrop\s*\{[^}]*motion-fade-in/);
    expect(css).toMatch(/\[role='alert'\],\s*\[role='status'\]\s*\{[^}]*motion-fade-in/);
  });

  it('Tailwind mengekspos token yang sama (duration-fast/base/slow, ease-soft)', () => {
    for (const t of [
      'var(--motion-fast)',
      'var(--motion-base)',
      'var(--motion-slow)',
      'var(--ease-soft)',
    ]) {
      expect(tailwind).toContain(t);
    }
  });
});
