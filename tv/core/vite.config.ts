import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import tailwindcss from '@tailwindcss/postcss';
import type { AcceptedPlugin, AtRule, Root } from 'postcss';

const rootDir = __dirname;
const repoRoot = path.resolve(rootDir, '../..');
const frontendSrc = path.resolve(repoRoot, 'web/src');

function stripWhereSelectors(selector: string): string {
  let out = selector;
  while (true) {
    const idx = out.indexOf(':where(');
    if (idx === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = idx + 7; i < out.length; i += 1) {
      const ch = out[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        if (depth === 0) {
          end = i;
          break;
        }
        depth -= 1;
      }
    }
    if (end === -1) break;
    const inner = out.slice(idx + 7, end);
    out = out.slice(0, idx) + inner + out.slice(end + 1);
  }
  return out;
}

function splitCssArgs(value: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    if (depth === 0 && /\s/.test(ch)) {
      if (current.trim()) {
        parts.push(current.trim());
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const LOGICAL_PAIR_MAP: Record<string, [string, string]> = {
  'inset-inline': ['left', 'right'],
  'inset-block': ['top', 'bottom'],
  'margin-inline': ['margin-left', 'margin-right'],
  'margin-block': ['margin-top', 'margin-bottom'],
  'padding-inline': ['padding-left', 'padding-right'],
  'padding-block': ['padding-top', 'padding-bottom'],
  'border-inline-width': ['border-left-width', 'border-right-width'],
  'border-block-width': ['border-top-width', 'border-bottom-width'],
};

const LOGICAL_SINGLE_MAP: Record<string, string> = {
  'inline-size': 'width',
  'block-size': 'height',
  'inset-inline-start': 'left',
  'inset-inline-end': 'right',
  'margin-inline-start': 'margin-left',
  'margin-inline-end': 'margin-right',
  'padding-inline-start': 'padding-left',
  'padding-inline-end': 'padding-right',
};

function tizenLegacyCssPlugin(): AcceptedPlugin {
  return {
    postcssPlugin: 'tizen-legacy-css',
    OnceExit(root: Root) {
      let hasLayer = true;
      while (hasLayer) {
        hasLayer = false;
        root.walkAtRules('layer', (atRule: AtRule) => {
          hasLayer = true;
          if (atRule.nodes && atRule.nodes.length > 0) {
            atRule.replaceWith(atRule.nodes);
          } else {
            atRule.remove();
          }
        });
      }

      root.walkRules((rule) => {
        if (rule.selector.includes(':where(')) {
          rule.selector = stripWhereSelectors(rule.selector);
        }
      });

const TAILWIND_COLOR_MAP: Record<string, [number, number, number]> = {
  '--color-white': [255, 255, 255],
  '--color-black': [0, 0, 0],
  '--color-slate-50': [248, 250, 252],
  '--color-slate-100': [241, 245, 249],
  '--color-slate-200': [226, 232, 240],
  '--color-slate-300': [203, 213, 225],
  '--color-slate-400': [148, 163, 184],
  '--color-slate-500': [100, 116, 139],
  '--color-slate-600': [71, 85, 105],
  '--color-slate-700': [51, 65, 85],
  '--color-slate-800': [30, 41, 59],
  '--color-slate-900': [15, 23, 42],
  '--color-slate-950': [2, 6, 23],
  '--color-gray-50': [249, 250, 251],
  '--color-gray-100': [243, 244, 246],
  '--color-gray-200': [229, 231, 235],
  '--color-gray-300': [209, 213, 219],
  '--color-gray-400': [156, 163, 175],
  '--color-gray-500': [107, 114, 128],
  '--color-gray-600': [75, 85, 99],
  '--color-gray-700': [55, 65, 81],
  '--color-gray-800': [31, 41, 55],
  '--color-gray-900': [17, 24, 39],
  '--color-gray-950': [3, 7, 18],
  '--color-zinc-50': [250, 250, 250],
  '--color-zinc-100': [244, 244, 245],
  '--color-zinc-200': [228, 228, 231],
  '--color-zinc-300': [212, 212, 216],
  '--color-zinc-400': [161, 161, 170],
  '--color-zinc-500': [113, 113, 122],
  '--color-zinc-600': [82, 82, 91],
  '--color-zinc-700': [63, 63, 70],
  '--color-zinc-800': [39, 39, 42],
  '--color-zinc-900': [24, 24, 27],
  '--color-zinc-950': [9, 9, 11],
  '--color-neutral-50': [250, 250, 250],
  '--color-neutral-100': [245, 245, 245],
  '--color-neutral-200': [229, 229, 229],
  '--color-neutral-300': [212, 212, 212],
  '--color-neutral-400': [163, 163, 163],
  '--color-neutral-500': [115, 115, 115],
  '--color-neutral-600': [82, 82, 82],
  '--color-neutral-700': [64, 64, 64],
  '--color-neutral-800': [38, 38, 38],
  '--color-neutral-900': [23, 23, 23],
  '--color-neutral-950': [10, 10, 10],
  '--color-red-50': [254, 242, 242],
  '--color-red-100': [254, 226, 226],
  '--color-red-200': [254, 202, 202],
  '--color-red-300': [252, 165, 165],
  '--color-red-400': [248, 113, 113],
  '--color-red-500': [239, 68, 68],
  '--color-red-600': [220, 38, 38],
  '--color-red-700': [185, 28, 28],
  '--color-red-800': [153, 27, 27],
  '--color-red-900': [127, 29, 29],
  '--color-red-950': [69, 10, 10],
  '--color-rose-50': [255, 241, 242],
  '--color-rose-100': [255, 228, 230],
  '--color-rose-200': [254, 205, 211],
  '--color-rose-300': [253, 164, 175],
  '--color-rose-400': [251, 113, 133],
  '--color-rose-500': [244, 63, 94],
  '--color-rose-600': [225, 29, 72],
  '--color-rose-700': [190, 18, 60],
  '--color-rose-800': [159, 18, 57],
  '--color-rose-900': [136, 19, 55],
  '--color-rose-950': [76, 5, 25],
  '--color-amber-50': [255, 251, 235],
  '--color-amber-100': [254, 243, 199],
  '--color-amber-200': [253, 230, 138],
  '--color-amber-300': [252, 211, 77],
  '--color-amber-400': [251, 191, 36],
  '--color-amber-500': [245, 158, 11],
  '--color-amber-600': [217, 119, 6],
  '--color-amber-700': [180, 83, 9],
  '--color-amber-800': [146, 64, 14],
  '--color-amber-900': [120, 53, 15],
  '--color-amber-950': [69, 26, 3],
  '--color-emerald-50': [236, 253, 245],
  '--color-emerald-100': [209, 250, 229],
  '--color-emerald-200': [167, 243, 208],
  '--color-emerald-300': [110, 231, 183],
  '--color-emerald-400': [52, 211, 153],
  '--color-emerald-500': [16, 185, 129],
  '--color-emerald-600': [5, 150, 105],
  '--color-emerald-700': [4, 120, 87],
  '--color-emerald-800': [6, 95, 70],
  '--color-emerald-900': [6, 78, 59],
  '--color-emerald-950': [2, 44, 34],
  '--color-sky-50': [240, 249, 255],
  '--color-sky-100': [224, 242, 254],
  '--color-sky-200': [186, 230, 253],
  '--color-sky-300': [125, 211, 252],
  '--color-sky-400': [56, 189, 248],
  '--color-sky-500': [14, 165, 233],
  '--color-sky-600': [2, 132, 199],
  '--color-sky-700': [3, 105, 161],
  '--color-sky-800': [7, 89, 133],
  '--color-sky-900': [12, 74, 110],
  '--color-sky-950': [8, 47, 73],
  '--color-blue-50': [239, 246, 255],
  '--color-blue-100': [219, 234, 254],
  '--color-blue-200': [191, 219, 254],
  '--color-blue-300': [147, 197, 253],
  '--color-blue-400': [96, 165, 250],
  '--color-blue-500': [59, 130, 246],
  '--color-blue-600': [37, 99, 235],
  '--color-blue-700': [29, 78, 216],
  '--color-blue-800': [30, 64, 175],
  '--color-blue-900': [30, 58, 138],
  '--color-blue-950': [23, 37, 84],
  '--color-indigo-50': [238, 242, 255],
  '--color-indigo-100': [224, 231, 255],
  '--color-indigo-200': [199, 210, 254],
  '--color-indigo-300': [165, 180, 252],
  '--color-indigo-400': [129, 140, 248],
  '--color-indigo-500': [99, 102, 241],
  '--color-indigo-600': [79, 70, 229],
  '--color-indigo-700': [67, 56, 202],
  '--color-indigo-800': [55, 48, 163],
  '--color-indigo-900': [49, 46, 129],
  '--color-indigo-950': [30, 27, 75],
  '--color-purple-50': [250, 245, 255],
  '--color-purple-100': [243, 232, 255],
  '--color-purple-200': [233, 213, 255],
  '--color-purple-300': [216, 180, 254],
  '--color-purple-400': [192, 132, 252],
  '--color-purple-500': [168, 85, 247],
  '--color-purple-600': [147, 51, 234],
  '--color-purple-700': [126, 34, 206],
  '--color-purple-800': [107, 33, 168],
  '--color-purple-900': [88, 28, 135],
  '--color-purple-950': [59, 7, 100],
};

function parseCssColorToRgba(raw: string): [number, number, number, number] | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return [0, 0, 0, 0];
  if (s === 'white') return [255, 255, 255, 1];
  if (s === 'black') return [0, 0, 0, 1];
  if (s === 'currentcolor') return [255, 255, 255, 1];

  const varMatch = /^var\(\s*(--color-[a-z0-9-]+)(?:\s*,[^)]+)?\)$/.exec(s);
  if (varMatch) {
    const rgb = TAILWIND_COLOR_MAP[varMatch[1]];
    if (rgb) return [rgb[0], rgb[1], rgb[2], 1];
  }

  const hex3 = /^#([0-9a-f]{3})$/.exec(s);
  if (hex3) {
    const h = hex3[1];
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      1,
    ];
  }
  const hex6 = /^#([0-9a-f]{6})$/.exec(s);
  if (hex6) {
    const h = hex6[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      1,
    ];
  }
  const hex8 = /^#([0-9a-f]{8})$/.exec(s);
  if (hex8) {
    const h = hex8[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      parseInt(h.slice(6, 8), 16) / 255,
    ];
  }

  const rgbMatch = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/.exec(s);
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))));
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith('%') ? Number(rgbMatch[4].slice(0, -1)) / 100 : Number(rgbMatch[4]);
    }
    return [r, g, b, Math.max(0, Math.min(1, a))];
  }
  return null;
}

function parseColorMixStop(raw: string): { color: string; pct: number | null } {
  const trimmed = raw.trim();
  const trailingPct = /^(.+?)\s+([0-9.]+)%$/.exec(trimmed);
  if (trailingPct) {
    return { color: trailingPct[1].trim(), pct: Number(trailingPct[2]) };
  }
  const leadingPct = /^([0-9.]+)%\s+(.+)$/.exec(trimmed);
  if (leadingPct) {
    return { color: leadingPct[2].trim(), pct: Number(leadingPct[1]) };
  }
  return { color: trimmed, pct: null };
}

function formatRgba(r: number, g: number, b: number, a: number): string {
  const alpha = Math.max(0, Math.min(1, a));
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(alpha.toFixed(4))})`;
}

function replaceColorMix(value: string): string {
  let out = value;
  let safety = 0;
  while (safety++ < 25) {
    const idx = out.toLowerCase().indexOf('color-mix(');
    if (idx === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = idx + 'color-mix('.length - 1; i < out.length; i++) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = out.slice(idx + 'color-mix('.length, end);
    const commaParts: string[] = [];
    let pDepth = 0;
    let start = 0;
    for (let j = 0; j < inner.length; j++) {
      if (inner[j] === '(') pDepth++;
      else if (inner[j] === ')') pDepth = Math.max(0, pDepth - 1);
      else if (inner[j] === ',' && pDepth === 0) {
        commaParts.push(inner.slice(start, j).trim());
        start = j + 1;
      }
    }
    commaParts.push(inner.slice(start).trim());

    const stop1 = parseColorMixStop(commaParts[1] ?? '');
    const stop2 = parseColorMixStop(commaParts[2] ?? '');
    let pct1 = stop1.pct;
    let pct2 = stop2.pct;
    if (pct1 === null && pct2 === null) {
      pct1 = 50;
      pct2 = 50;
    } else if (pct1 !== null && pct2 === null) {
      pct2 = Math.max(0, 100 - pct1);
    } else if (pct1 === null && pct2 !== null) {
      pct1 = Math.max(0, 100 - pct2);
    }

    const c1 = parseCssColorToRgba(stop1.color);
    const c2 = parseCssColorToRgba(stop2.color);
    let replacement = 'rgba(255, 255, 255, 0.14)';

    if (c1 && c2) {
      const w1 = (pct1 ?? 50) / 100;
      const w2 = (pct2 ?? 50) / 100;
      const is1Transparent = stop1.color.toLowerCase() === 'transparent' || c1[3] === 0;
      const is2Transparent = stop2.color.toLowerCase() === 'transparent' || c2[3] === 0;

      if (is2Transparent && !is1Transparent) {
        replacement = formatRgba(c1[0], c1[1], c1[2], c1[3] * w1);
      } else if (is1Transparent && !is2Transparent) {
        replacement = formatRgba(c2[0], c2[1], c2[2], c2[3] * w2);
      } else if (is1Transparent && is2Transparent) {
        replacement = 'rgba(0, 0, 0, 0)';
      } else {
        const total = w1 + w2 || 1;
        const f1 = w1 / total;
        const f2 = w2 / total;
        replacement = formatRgba(
          c1[0] * f1 + c2[0] * f2,
          c1[1] * f1 + c2[1] * f2,
          c1[2] * f1 + c2[2] * f2,
          c1[3] * f1 + c2[3] * f2,
        );
      }
    } else if (c1) {
      replacement = formatRgba(c1[0], c1[1], c1[2], c1[3] * ((pct1 ?? 100) / 100));
    } else if (c2) {
      replacement = formatRgba(c2[0], c2[1], c2[2], c2[3] * ((pct2 ?? 100) / 100));
    }

    out = out.slice(0, idx) + replacement + out.slice(end + 1);
  }
  return out;
}

function oklabToRgba(L: number, a: number, b: number, alpha: number): string {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  const toSrgb = (c: number) => {
    const cl = Math.max(0, Math.min(1, c));
    return Math.round((cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055) * 255);
  };
  const r = toSrgb(lr);
  const g = toSrgb(lg);
  const bl = toSrgb(lb);
  return alpha < 1 ? formatRgba(r, g, bl, alpha) : `rgb(${r}, ${g}, ${bl})`;
}

function parsePercentOrNumber(raw: string, percentScale: number): number {
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    return (Number(trimmed.slice(0, -1)) / 100) * percentScale;
  }
  return Number(trimmed);
}

function parseHueDeg(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (s.endsWith('rad')) return (Number(s.slice(0, -3)) * 180) / Math.PI;
  if (s.endsWith('turn')) return Number(s.slice(0, -4)) * 360;
  if (s.endsWith('grad')) return Number(s.slice(0, -4)) * 0.9;
  if (s.endsWith('deg')) return Number(s.slice(0, -3));
  return Number(s);
}

function replaceModernColorSyntax(value: string): string {
  let out = value;
  out = out.replace(
    /oklch\(\s*([^\s/)]+)\s+([^\s/)]+)\s+([^\s/)]+)(?:\s*\/\s*([^)]+))?\s*\)/gi,
    (_m, lRaw, cRaw, hRaw, aRaw) => {
      const L = parsePercentOrNumber(lRaw, 1);
      const C = parsePercentOrNumber(cRaw, 0.4);
      const H = parseHueDeg(hRaw);
      if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H)) return _m;
      const rad = (H * Math.PI) / 180;
      const alpha = aRaw !== undefined ? parsePercentOrNumber(aRaw, 1) : 1;
      return oklabToRgba(L, C * Math.cos(rad), C * Math.sin(rad), Number.isFinite(alpha) ? alpha : 1);
    },
  );
  out = out.replace(
    /oklab\(\s*([^\s/)]+)\s+([^\s/)]+)\s+([^\s/)]+)(?:\s*\/\s*([^)]+))?\s*\)/gi,
    (_m, lRaw, aRaw, bRaw, alphaRaw) => {
      const L = parsePercentOrNumber(lRaw, 1);
      const a = parsePercentOrNumber(aRaw, 0.4);
      const b = parsePercentOrNumber(bRaw, 0.4);
      if (!Number.isFinite(L) || !Number.isFinite(a) || !Number.isFinite(b)) return _m;
      const alpha = alphaRaw !== undefined ? parsePercentOrNumber(alphaRaw, 1) : 1;
      return oklabToRgba(L, a, b, Number.isFinite(alpha) ? alpha : 1);
    },
  );
  out = out.replace(
    /rgba?\(\s*([0-9.]+%?)\s+([0-9.]+%?)\s+([0-9.]+%?)(?:\s*\/\s*([0-9.]+%?))?\s*\)/gi,
    (_m, rRaw, gRaw, bRaw, aRaw) => {
      const r = Math.max(0, Math.min(255, Math.round(parsePercentOrNumber(rRaw, 255))));
      const g = Math.max(0, Math.min(255, Math.round(parsePercentOrNumber(gRaw, 255))));
      const b = Math.max(0, Math.min(255, Math.round(parsePercentOrNumber(bRaw, 255))));
      if (aRaw !== undefined) {
        const a = parsePercentOrNumber(aRaw, 1);
        return formatRgba(r, g, b, Number.isFinite(a) ? a : 1);
      }
      return `rgb(${r}, ${g}, ${b})`;
    },
  );
  return out;
}

      root.walkDecls((decl) => {
        if (typeof decl.value === 'string') {
          if (/gradient\(/i.test(decl.value) && /\s+in\s+(oklab|oklch|srgb|hsl|lab|lch)\b/i.test(decl.value)) {
            decl.value = decl.value.replace(/\s+in\s+(oklab|oklch|srgb|hsl|lab|lch)\b/gi, '');
          }
          if (/oklch\(|oklab\(|rgba?\(\s*[0-9.]+%?\s+[0-9.]+%?/i.test(decl.value)) {
            decl.value = replaceModernColorSyntax(decl.value);
          }
          if (/color-mix\(/i.test(decl.value)) {
            decl.value = replaceColorMix(decl.value);
          }
        }
        if (decl.prop === 'inset') {
          const args = splitCssArgs(decl.value);
          const top = args[0] ?? '0';
          const right = args[1] ?? top;
          const bottom = args[2] ?? top;
          const left = args[3] ?? right;
          decl.cloneBefore({ prop: 'top', value: top });
          decl.cloneBefore({ prop: 'right', value: right });
          decl.cloneBefore({ prop: 'bottom', value: bottom });
          decl.cloneBefore({ prop: 'left', value: left });
          decl.remove();
          return;
        }
        const pair = LOGICAL_PAIR_MAP[decl.prop];
        if (pair) {
          const args = splitCssArgs(decl.value);
          const firstVal = args[0] ?? decl.value;
          const secondVal = args[1] ?? firstVal;
          decl.cloneBefore({ prop: pair[0], value: firstVal });
          decl.cloneBefore({ prop: pair[1], value: secondVal });
          decl.remove();
          return;
        }

        const singleProp = LOGICAL_SINGLE_MAP[decl.prop];
        if (singleProp) {
          decl.prop = singleProp;
          return;
        }

        if (decl.prop === 'translate' || decl.prop === 'scale' || decl.prop === 'rotate') {
          return;
        }
      });

      root.walkRules((rule) => {
        const transformParts: string[] = [];
        const convertedNodes: any[] = [];
        let existingTransformDecl: any = null;
        let firstIndividualDecl: any = null;

        rule.each((node) => {
          if (node.type !== 'decl') return;
          if (node.prop === 'transform') {
            existingTransformDecl = node;
            return;
          }
          if (node.prop === 'translate' || node.prop === 'scale' || node.prop === 'rotate') {
            const val = node.value.trim();
            if (!val || val === 'none' || val === 'initial' || val === 'inherit') return;
            const args = splitCssArgs(val);
            let transformVal = '';
            if (node.prop === 'translate') {
              transformVal = args.length >= 2 ? `translate(${args[0]}, ${args[1]})` : `translateX(${args[0]})`;
            } else if (node.prop === 'scale') {
              transformVal = args.length >= 2 ? `scale(${args[0]}, ${args[1]})` : `scale(${args[0]})`;
            } else {
              transformVal = `rotate(${args[0]})`;
            }
            if (!firstIndividualDecl) firstIndividualDecl = node;
            transformParts.push(transformVal);
            convertedNodes.push(node);
          }
        });

        if (transformParts.length > 0) {
          const existingVal = existingTransformDecl?.value?.trim();
          const hasExisting =
            existingVal && existingVal !== 'none' && existingVal !== 'initial' && existingVal !== 'inherit';
          const merged = hasExisting
            ? `${existingVal} ${transformParts.join(' ')}`
            : transformParts.join(' ');
          if (existingTransformDecl) {
            existingTransformDecl.value = merged;
          } else if (firstIndividualDecl) {
            firstIndividualDecl.cloneBefore({ prop: 'transform', value: merged });
          }
          for (const node of convertedNodes) {
            node.remove();
          }
        }
      });
    },
  };
}

function stripCrossoriginForTv(): Plugin {
  return {
    name: 'strip-crossorigin-for-tv',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(/\s+crossorigin(?:="[^"]*")?/g, '');
      },
    },
  };
}

export default defineConfig({
  root: rootDir,
  base: './',
  plugins: [
    react(),
    legacy({
      targets: ['chrome >= 53', 'safari >= 12'],
      renderModernChunks: false,
      modernPolyfills: true,
    }),
    stripCrossoriginForTv(),
  ],
  css: {
    postcss: {
      plugins: [tailwindcss(), tizenLegacyCssPlugin()],
    },
  },
  resolve: {
    alias: {
      '@/context/AuthContext': path.resolve(rootDir, 'src/tv-auth-shim.tsx'),
      '@clerk/nextjs': path.resolve(rootDir, 'src/clerk-shim.ts'),
      '@': frontendSrc,
    },
    dedupe: ['react', 'react-dom'],
  },
  define: {
    'process.env.NEXT_PUBLIC_TV_PACKAGED': JSON.stringify('1'),
    'process.env.NEXT_PUBLIC_API_BASE_URL': JSON.stringify('https://cinematch-azure.vercel.app/api/v1'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: path.resolve(repoRoot, 'tv/dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2018',
    cssTarget: 'chrome61',
  },
});
