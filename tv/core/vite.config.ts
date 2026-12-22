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

function replaceColorMix(value: string): string {
  let out = value;
  let safety = 0;
  while (safety++ < 20) {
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
    const baseCandidate = (commaParts[1] ?? '').replace(/\s+\d+%$/, '').trim();
    const fallbackColor =
      baseCandidate && !/^(transparent|currentcolor|oklch|oklab)/i.test(baseCandidate)
        ? baseCandidate
        : 'rgba(255, 255, 255, 0.14)';
    out = out.slice(0, idx) + fallbackColor + out.slice(end + 1);
  }
  return out;
}

      root.walkDecls((decl) => {
        if (typeof decl.value === 'string') {
          if (/gradient\(/i.test(decl.value) && /\s+in\s+(oklab|oklch|srgb|hsl|lab|lch)\b/i.test(decl.value)) {
            decl.value = decl.value.replace(/\s+in\s+(oklab|oklch|srgb|hsl|lab|lch)\b/gi, '');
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
          const val = decl.value.trim();
          if (val && val !== 'none' && val !== 'initial' && val !== 'inherit') {
            const args = splitCssArgs(val);
            let transformVal = '';
            if (decl.prop === 'translate') {
              transformVal = args.length >= 2 ? `translate(${args[0]}, ${args[1]})` : `translateX(${args[0]})`;
            } else if (decl.prop === 'scale') {
              transformVal = args.length >= 2 ? `scale(${args[0]}, ${args[1]})` : `scale(${args[0]})`;
            } else {
              transformVal = `rotate(${args[0]})`;
            }
            decl.cloneBefore({ prop: 'transform', value: transformVal });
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
