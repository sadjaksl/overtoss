/**
 * 零依赖单文件打包脚本
 * 将 index.html + src/styles.css + 全部 ES Modules 按拓扑依赖内联打包为单个离线 HTML 文件：
 * dist/叠抛_OVERTOSS_单文件版.html
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const OUTPUT_FILE = path.join(DIST_DIR, '叠抛_OVERTOSS_单文件版.html');

// 按依赖拓扑顺序排列模块
const MODULE_ORDER = [
  'src/js/palette.js',
  'src/js/shapes.js',
  'src/js/engine.js',
  'src/js/renderer.js',
  'src/js/audio.js',
  'src/js/inputs/cameraTracker.js',
  'src/js/inputs/motionToss.js',
  'src/js/inputs/coplaySimulator.js',
  'src/js/exporter.js',
  'src/js/archive.js',
  'src/js/main.js'
];

function stripModuleSyntax(code) {
  // 去掉跨行与单行 import 语句
  let out = code.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // 去掉 export 修饰符，保留声明本身
  out = out.replace(/^\s*export\s+(?=(const|let|var|function|class|async\s+function)\b)/gm, '');
  return out.trim();
}

export function buildStandalone() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8');

  const chunks = MODULE_ORDER.map((relPath) => {
    const raw = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    return `/* ---- ${relPath} ---- */\n${stripModuleSyntax(raw)}`;
  });

  const bundledJs = `(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();`;

  // 语法校验：确保单文件内联脚本无任何语法冲突或重复标识符
  new vm.Script(bundledJs, { filename: 'overtoss-standalone-bundle.js' });

  let singleHtml = html.replace(
    /<link\s+rel="stylesheet"\s+href="\.\/src\/styles\.css(?:\?[^"]*)?"\s*\/?>/,
    `<style>\n${css}\n  </style>`
  );

  singleHtml = singleHtml.replace(
    /<script\s+type="module"\s+src="\.\/src\/js\/main\.js(?:\?[^"]*)?"><\/script>/,
    `<script>\n${bundledJs}\n  </script>`
  );

  if (singleHtml.includes('./src/styles.css') || singleHtml.includes('./src/js/main.js')) {
    throw new Error('单文件内联替换未完全匹配，请检查 index.html 中的资源路径');
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, singleHtml, 'utf8');

  const kb = (Buffer.byteLength(singleHtml, 'utf8') / 1024).toFixed(1);
  console.log(`Built standalone HTML: ${OUTPUT_FILE} (${kb} KB)`);
  return { outputFile: OUTPUT_FILE, sizeBytes: Buffer.byteLength(singleHtml, 'utf8') };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-standalone.mjs')) {
  buildStandalone();
}
