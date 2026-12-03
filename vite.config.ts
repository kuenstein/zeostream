import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {createRequire} from 'node:module';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

const require = createRequire(import.meta.url);

function unwrapBalancedPseudo(selector: string, pseudoName: string): string {
  const token = `${pseudoName}(`;
  let out = selector;
  let idx = out.indexOf(token);
  let guard = 0;
  while (idx !== -1 && guard < 24) {
    guard++;
    const startArgs = idx + token.length;
    let depth = 1;
    let i = startArgs;
    while (i < out.length && depth > 0) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') depth--;
      i++;
    }
    if (depth !== 0) break;
    const inner = out.slice(startArgs, i - 1);
    // Only unwrap when inner doesn't contain top-level commas after a prefix selector
    // e.g. ":where(.space-y-4>:not(:last-child))" or ":is(:where(.group):hover .foo)"
    const hasTopComma = (() => {
      let d = 0;
      for (const ch of inner) {
        if (ch === '(') d++;
        else if (ch === ')') d--;
        else if (ch === ',' && d === 0) return true;
      }
      return false;
    })();
    if (hasTopComma) break;
    out = out.slice(0, idx) + inner + out.slice(i);
    idx = out.indexOf(token);
  }
  return out;
}

function transformCssForSmartTv(cssCode: string, filename: string, minify: boolean): string {
  const postcss = require('postcss') as typeof import('postcss');
  const lightningcss = require('lightningcss') as {
    transform: (opts: {
      filename: string;
      code: Uint8Array;
      minify?: boolean;
      targets?: {chrome?: number; safari?: number};
    }) => {code: Uint8Array};
  };

  // Pass 1: LightningCSS downlevels @media (width >= ...), oklch(), 4/8-digit hex, inset, inset-inline, margin-block, etc.
  const lowered = lightningcss.transform({
    filename,
    code: Buffer.from(cssCode),
    minify: false,
    targets: {
      chrome: 60 << 16,
      safari: 11 << 16,
    },
  });

  const root = postcss.parse(Buffer.from(lowered.code).toString('utf8'));

  // 1) Unwrap @layer rules while keeping exact source cascade order
  let layerFound = true;
  let layerPass = 0;
  while (layerFound && layerPass < 8) {
    layerFound = false;
    layerPass++;
    root.walkAtRules('layer', (atRule) => {
      layerFound = true;
      if (!atRule.nodes || atRule.nodes.length === 0) {
        atRule.remove();
      } else {
        atRule.replaceWith(atRule.nodes);
      }
    });
  }

  // 2) Upgrade solid var(--brand-*) fallbacks next to @supports (color:color-mix(...)) rules
  //    to rgba(var(--brand-*-rgb), alpha) so Smart TVs without color-mix keep true transparency
  root.walkAtRules('supports', (atRule) => {
    if (!atRule.params.includes('color-mix')) return;
    const prev = atRule.prev();
    if (!prev || prev.type !== 'rule') return;
    atRule.walkRules((supRule) => {
      if (supRule.selector !== prev.selector) return;
      supRule.walkDecls((supDecl) => {
        const m = supDecl.value.match(
          /color-mix\(\s*in\s+oklab\s*,\s*var\((--brand-[a-z0-9-]+)\)\s+([0-9.]+)%\s*,\s*transparent\s*\)/i
        );
        if (!m) return;
        const varName = m[1];
        const alpha = Number((parseFloat(m[2]) / 100).toFixed(4));
        prev.walkDecls(supDecl.prop, (prevDecl) => {
          if (prevDecl.value.trim() === `var(${varName})`) {
            prevDecl.value = `rgba(var(${varName}-rgb), ${alpha})`;
          }
        });
      });
    });
  });

  // 3) Simplify :where(...) / :is(...) selectors and inject safe property fallbacks
  const translateFallbackRules: import('postcss').Rule[] = [];
  const scaleFallbackRules: import('postcss').Rule[] = [];
  const rotateFallbackRules: import('postcss').Rule[] = [];

  root.walkRules((rule) => {
    if (rule.selector.includes(':where(')) {
      rule.selector = unwrapBalancedPseudo(rule.selector, ':where');
    }
    if (rule.selector.includes(':is(')) {
      rule.selector = unwrapBalancedPseudo(rule.selector, ':is');
    }

    const parentAtRule = rule.parent?.type === 'atrule' ? (rule.parent as import('postcss').AtRule) : null;
    const insideSupports = parentAtRule?.name === 'supports';

    rule.walkDecls((decl) => {
      if (decl.prop === 'overflow-x' && decl.value === 'clip') {
        const hasHidden = rule.some((n) => n.type === 'decl' && n.prop === 'overflow-x' && n.value === 'hidden');
        if (!hasHidden) decl.cloneBefore({value: 'hidden'});
      }

      if (/\b\d+(?:\.\d+)?dvh\b/.test(decl.value)) {
        const vhVal = decl.value.replace(/(\d+(?:\.\d+)?)dvh\b/g, '$1vh');
        const hasVh = rule.some((n) => n.type === 'decl' && n.prop === decl.prop && n.value === vhVal);
        if (!hasVh) decl.cloneBefore({value: vhVal});
      }

      if (decl.prop === '--tw-gradient-position' && /\s+in\s+(?:oklab|oklch|srgb|hsl|lab|lch)/i.test(decl.value)) {
        decl.value = decl.value.replace(
          /\s+in\s+(?:oklab|oklch|srgb|hsl|lab|lch)(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?/gi,
          ''
        );
      }

      if (!insideSupports) {
        if (decl.prop === 'translate' && decl.value.includes('--tw-translate-')) {
          translateFallbackRules.push(
            postcss.rule({
              selector: rule.selector,
              nodes: [
                postcss.decl({
                  prop: 'transform',
                  value: 'translate(var(--tw-translate-x, 0), var(--tw-translate-y, 0))',
                }),
              ],
            })
          );
        } else if (decl.prop === 'scale') {
          const val = decl.value.includes('--tw-scale-')
            ? 'scale(var(--tw-scale-x, 1), var(--tw-scale-y, 1))'
            : `scale(${decl.value})`;
          scaleFallbackRules.push(
            postcss.rule({
              selector: rule.selector,
              nodes: [postcss.decl({prop: 'transform', value: val})],
            })
          );
        } else if (decl.prop === 'rotate') {
          rotateFallbackRules.push(
            postcss.rule({
              selector: rule.selector,
              nodes: [postcss.decl({prop: 'transform', value: `rotate(${decl.value})`})],
            })
          );
        }
      }
    });
  });

  if (translateFallbackRules.length > 0) {
    root.append(postcss.atRule({name: 'supports', params: 'not (translate: 0px)', nodes: translateFallbackRules}));
  }
  if (scaleFallbackRules.length > 0) {
    root.append(postcss.atRule({name: 'supports', params: 'not (scale: 1)', nodes: scaleFallbackRules}));
  }
  if (rotateFallbackRules.length > 0) {
    root.append(postcss.atRule({name: 'supports', params: 'not (rotate: 0deg)', nodes: rotateFallbackRules}));
  }

  // Pass 2: Minify cleanly with LightningCSS if requested
  const finalOut = lightningcss.transform({
    filename,
    code: Buffer.from(root.toString()),
    minify,
    targets: {
      chrome: 60 << 16,
      safari: 11 << 16,
    },
  });

  return Buffer.from(finalOut.code).toString('utf8');
}

function smartTvCssCompatPlugin(): Plugin {
  let isBuild = false;
  return {
    name: 'smart-tv-css-compat',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    transform(code, id) {
      if (isBuild) return null;
      if (!/\.css(?:\?.*)?$/.test(id) || id.includes('/.vite/')) return null;
      if (!code.includes('@layer') && !code.includes('width>=') && !code.includes('oklch(')) {
        return null;
      }
      return {
        code: transformCssForSmartTv(code, id.split('?')[0], false),
        map: null,
      };
    },
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type === 'asset' && fileName.endsWith('.css') && typeof asset.source === 'string') {
          asset.source = transformCssForSmartTv(asset.source, fileName, true);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      smartTvCssCompatPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: ['es2020', 'chrome75', 'safari14'],
      cssTarget: ['chrome60', 'safari11'],
      chunkSizeWarningLimit: 750,
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('@firebase/firestore') || id.includes('firebase/firestore')) {
              return 'vendor-firebase-db';
            }
            if (id.includes('@firebase/auth') || id.includes('firebase/auth')) {
              return 'vendor-firebase-auth';
            }
            if (id.includes('firebase') || id.includes('@firebase')) {
              return 'vendor-firebase-core';
            }
            if (id.includes('hls.js') || id.includes('mux.js')) return 'vendor-media';
            if (id.includes('motion')) return 'vendor-motion';
            if (id.includes('react-router') || id.includes('/react/') || id.includes('/react-dom/')) {
              return 'vendor-react';
            }
            return undefined;
          },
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
