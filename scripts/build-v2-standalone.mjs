/**
 * 叠抛 OVERTOSS V2 — 零依赖离线单文件打包脚本
 * 输出：dist/叠抛_OVERTOSS_V2_单文件版.html（与旧版 dist/叠抛_OVERTOSS_单文件版.html 完全独立）
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const V2_DIR = path.join(ROOT, 'v2');
const DIST_DIR = path.join(ROOT, 'dist');
const OUTPUT_FILE = path.join(DIST_DIR, '叠抛_OVERTOSS_V2_单文件版.html');

const V2_MODULE_ORDER = [
  'v2/src/js/palette.js',
  'v2/src/js/physics.js',
  'v2/src/js/audio.js',
  'v2/src/js/renderer.js',
  'v2/src/js/archive.js',
  'v2/src/js/inputs/cameraTracker.js',
  'v2/src/js/inputs/motionToss.js',
  'v2/src/js/main.js'
];

function stripModuleSyntax(code) {
  let out = code.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  out = out.replace(/^\s*export\s+(?=(const|let|var|function|class|async\s+function)\b)/gm, '');
  return out.trim();
}

export function buildV2Standalone() {
  const html = fs.readFileSync(path.join(V2_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(V2_DIR, 'src/styles.css'), 'utf8');

  const chunks = V2_MODULE_ORDER.map((relPath) => {
    const raw = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    return `/* ---- ${relPath} ---- */\n${stripModuleSyntax(raw)}`;
  });

  const bundledJs = `(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();`;

  // 语法与标识符冲突校验
  new vm.Script(bundledJs, { filename: 'overtoss-v2-standalone-bundle.js' });

  let singleHtml = html.replace(
    /<link\s+rel="stylesheet"\s+href="\.\/src\/styles\.css(?:\?[^"]*)?"\s*\/?>/,
    `<style>\n${css}\n  </style>`
  );

  singleHtml = singleHtml.replace(
    /<script\s+type="module"\s+src="\.\/src\/js\/main\.js(?:\?[^"]*)?"><\/script>/,
    `<script>\n${bundledJs}\n  </script>`
  );

  if (singleHtml.includes('./src/styles.css') || singleHtml.includes('./src/js/main.js')) {
    throw new Error('V2 单文件内联替换未完全匹配，请检查 v2/index.html 中的资源路径');
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, singleHtml, 'utf8');

  const kb = (Buffer.byteLength(singleHtml, 'utf8') / 1024).toFixed(1);
  console.log(`Built V2 standalone HTML: ${OUTPUT_FILE} (${kb} KB)`);
  return { outputFile: OUTPUT_FILE, sizeBytes: Buffer.byteLength(singleHtml, 'utf8') };
}

if (
  import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('build-v2-standalone.mjs')
) {
  buildV2Standalone();
}
