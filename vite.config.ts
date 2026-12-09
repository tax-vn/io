import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Converts an OKLCH color string into sRGB [r, g, b] (0..255).
 */
function oklchToRgb(L: number, C: number, Hdeg: number): [number, number, number] {
  const hRad = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toSrgb = (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    const gamma =
      clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(gamma * 255);
  };

  return [toSrgb(rLin), toSrgb(gLin), toSrgb(bLin)];
}

function parseColorToRgb(
  raw: string,
  cssVars: Record<string, string>
): [number, number, number] | null {
  let c = raw.trim();

  // Resolve CSS variable references like var(--color-white)
  const varMatch = c.match(/^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$/);
  if (varMatch && cssVars[varMatch[1]]) {
    c = cssVars[varMatch[1]].trim();
  }

  if (c === '#fff' || c === '#ffffff' || c === 'white') return [255, 255, 255];
  if (c === '#000' || c === '#000000' || c === 'black') return [0, 0, 0];

  const hex6 = c.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  const hex3 = c.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const h = hex3[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }

  const rgbMatch = c.match(/^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }

  return null;
}

/**
 * Unwraps `@layer name { ... }` blocks and converts `oklch()` + `color-mix()` + `@property`
 * into classic CSS so older Android projector WebViews (Chromium 55–110) render 100% accurately.
 */
function transformLegacyCss(css: string): string {
  // 1. Convert oklch(L C H) and oklch(L C H / A) to rgb() / rgba()
  let out = css.replace(
    /oklch\(\s*([0-9.]+)(%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?(?:\s*\/\s*([0-9.]+)(%?))?\s*\)/gi,
    (_m, lVal, lPct, cVal, hVal, aVal, aPct) => {
      const L = lPct ? Number(lVal) / 100 : Number(lVal);
      const C = Number(cVal);
      const H = Number(hVal);
      const [r, g, b] = oklchToRgb(L, C, H);
      if (aVal !== undefined) {
        const alpha = aPct ? Number(aVal) / 100 : Number(aVal);
        return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
      }
      return `rgb(${r}, ${g}, ${b})`;
    }
  );

  // 2. Collect defined CSS color variables so color-mix(in oklab, var(--color-...) ...) resolves cleanly
  const cssVars: Record<string, string> = {};
  const varDefRegex = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g;
  let m: RegExpExecArray | null;
  while ((m = varDefRegex.exec(out)) !== null) {
    cssVars[m[1]] = m[2].trim();
  }

  // 3. Convert color-mix(in oklab, <color> <pct>%, transparent) to rgba()
  out = out.replace(
    /color-mix\(\s*in\s+oklab\s*,\s*([^,()]+(?:\([^)]*\))?)\s+([0-9.]+)%\s*,\s*transparent\s*\)/gi,
    (_match, colorExpr, pctStr) => {
      const alpha = Math.round((Number(pctStr) / 100) * 1000) / 1000;
      const rgb = parseColorToRgb(colorExpr, cssVars);
      if (rgb) {
        return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
      }
      return `rgba(255, 255, 255, ${alpha})`;
    }
  );

  // 4. Remove `@property ... { ... }` rules (unsupported in Chromium < 85)
  out = out.replace(/@property\s+[^{]+\{[^}]*\}/g, '');

  // 5. Unwrap `@layer <name> { ... }` blocks (unsupported in Chromium < 99)
  let result = '';
  let i = 0;
  while (i < out.length) {
    if (out.startsWith('@layer', i)) {
      const semiIdx = out.indexOf(';', i);
      const braceIdx = out.indexOf('{', i);
      if (semiIdx !== -1 && (braceIdx === -1 || semiIdx < braceIdx)) {
        i = semiIdx + 1;
        continue;
      }
      if (braceIdx !== -1) {
        const header = out.slice(i, braceIdx).trim();
        let depth = 0;
        let j = braceIdx;
        for (; j < out.length; j++) {
          if (out[j] === '{') depth++;
          else if (out[j] === '}') {
            depth--;
            if (depth === 0) break;
          }
        }
        const inner = out.slice(braceIdx + 1, j);
        if (!/^@layer\s+properties\b/.test(header)) {
          result += inner;
        }
        i = j + 1;
        continue;
      }
    }
    result += out[i];
    i++;
  }

  // 6. Replace modern `rgb(r g b / a)` space syntax with classic `rgba(r, g, b, a)`
  result = result.replace(
    /rgb\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\/\s*([0-9.]+)(%?)\s*\)/g,
    (_m, r, g, b, a, aPct) => {
      const alpha = aPct ? Number(a) / 100 : Number(a);
      return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
    }
  );

  return result;
}

/**
 * Ensures the production bundle runs smoothly on older Android projectors & Smart TV WebViews:
 * - Unwraps Tailwind v4 CSS (@layer, oklch, color-mix, @property) in both external CSS and IIFE-inlined styles
 * - Converts `<script type="module" crossorigin>` into classic `<script defer>` matching IIFE output
 */
function projectorCompatPlugin(): Plugin {
  return {
    name: 'projector-compat-bundle',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css') && typeof item.source === 'string') {
          item.source = transformLegacyCss(item.source);
        } else if (item.type === 'chunk' && item.fileName.endsWith('.js')) {
          item.code = item.code.replace(
            /(__vite_style__\.textContent\s*=\s*)("(?:\\.|[^"\\])*")/g,
            (full, prefix, jsonStr) => {
              try {
                const rawCss = JSON.parse(jsonStr) as string;
                const legacyCss = transformLegacyCss(rawCss);
                return `${prefix}${JSON.stringify(legacyCss)}`;
              } catch {
                return full;
              }
            }
          );
        }
      }
    },
    transformIndexHtml(html) {
      return html
        .replace(
          /<script\s+type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/g,
          '<script defer src="$1"></script>'
        )
        .replace(
          /<script\s+type="module"\s+src="([^"]+)"><\/script>/g,
          '<script defer src="$1"></script>'
        )
        .replace(
          /<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/g,
          '<link rel="stylesheet" href="$1">'
        );
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      projectorCompatPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'hls.js': path.resolve(__dirname, 'node_modules/hls.js/dist/hls.min.mjs'),
      },
    },
    build: {
      // Transpile JS and CSS for Android 7–11 projector WebViews (Chromium 61+)
      target: ['es2015', 'chrome61'],
      cssTarget: 'chrome61',
      modulePreload: false,
      minify: true,
      rollupOptions: {
        output: {
          format: 'iife' as const,
          inlineDynamicImports: true,
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
