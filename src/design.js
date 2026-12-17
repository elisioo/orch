import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHIPPED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'design');
const UI_FILE = /\.(tsx|jsx|vue|svelte|astro|html|css|scss|sass|less)$/i;
const NOT_UI = /\.(test|spec|stories)\.[jt]sx$/i;

export function isUiFile(file) {
  return UI_FILE.test(file) && !NOT_UI.test(file);
}

export const DEFAULT_STYLE = 'shadcn';

export function listStyles() {
  const dir = path.join(SHIPPED, 'styles');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const text = fs.readFileSync(path.join(dir, f), 'utf8').trim();
      const [first, ...rest] = text.split('\n');
      return { name: f.slice(0, -3), summary: first.replace(/^#\s*/, ''), body: rest.join('\n').trim() };
    })
    .sort((a, b) => (a.name === DEFAULT_STYLE ? -1 : b.name === DEFAULT_STYLE ? 1 : a.name.localeCompare(b.name)));
}

export function findStyle(name) {
  const styles = listStyles();
  const style = styles.find((s) => s.name === String(name).toLowerCase());
  if (!style) throw new Error(`Unknown style "${name}". Choose one of: ${styles.map((s) => s.name).join(', ')}`);
  return style;
}

export function loadGuide(root, styleName = DEFAULT_STYLE) {
  const style = findStyle(styleName);
  const parts = [
    fs.readFileSync(path.join(SHIPPED, 'guide.md'), 'utf8'),
    fs.readFileSync(path.join(SHIPPED, 'references.md'), 'utf8'),
    `## Chosen style: ${style.name}. Where it differs from the general guide above, the style wins.\n${style.summary}\n${style.body}`,
  ];
  const project = path.join(root, 'DESIGN.md');
  if (fs.existsSync(project)) {
    parts.push(`## This project's own design rules (DESIGN.md). These win over everything above.\n${fs.readFileSync(project, 'utf8')}`);
  }
  return parts.map((p) => p.trim()).join('\n\n');
}

export function looksLikeFrontend(root) {
  const pkgFile = path.join(root, 'package.json');
  if (!fs.existsSync(pkgFile)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return ['react', 'next', 'vue', 'svelte', 'astro', 'solid-js', '@angular/core'].some((d) => d in deps);
  } catch {
    return false;
  }
}
