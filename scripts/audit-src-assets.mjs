/**
 * 审计 `src/assets/**`：打包进 bundle 的素材有没有人读。
 *
 * 【为什么需要这个脚本 —— 这是量尺的盲区】
 * `audit-asset-refs.mjs` 只扫 `public/assets`（161 个文件）。可项目还有 **1.3MB / 41 个文件**
 * 躺在 `src/assets`：勋章 17、字体 13、货物 10、日志页签 3、门牌 5。
 * 它们靠 `import.meta.glob` 或 CSS `url()` 进来，**任何一条漏接都不会 404、不会白屏，
 * 只会静静占着包体**——正是 2026-12-01 抓 `FX_ASSETS.spray` 时那类问题的另一片面。
 *
 * 三档判据（与 public 那份一致，多一档 pipeline）：
 *   literal   —— src 里出现完整路径 / 文件名 / 无扩展名主干
 *   glob      —— 被某个 `import.meta.glob('../../assets/xxx/*.webp')` 的模式覆盖
 *   css       —— 被某个 `.css` 的 `url('./assets/...')` 引用
 *   pipeline  —— 只有 `scripts/` 里的构建脚本读它（管线中间件，故意不进 dist）
 *   orphan    —— 四样都没有 → 真·零引用
 *
 * pipeline 单独一档而不是直接算 orphan，是因为它**不该被当作素材**：
 * `noto-serif-sc-subset.woff2`（379KB）是「整片 → 三片」切割的中间产物，
 * 每次改文案都要重跑 `make_font_subset.py`。它在仓库里是为了让 `split_font_subset.py`
 * 能单独跑。**但它不许被任何前端代码 glob 到**——否则 379KB 直接进首屏。
 * 这一档就是用来盯住"它有没有被误接进运行时"。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');
const ASSETS = path.join(SRC, 'assets');
const SCRIPTS = path.join(ROOT, 'scripts');

/** 不是素材的清单文件（文案表、覆盖率、unicode-range） */
const NOT_ASSET = /\.(txt|json|md)$/;

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

const srcFiles = walk(SRC).filter((p) => /\.(ts|tsx|css)$/.test(p));
const codeTxt = srcFiles.filter((p) => /\.(ts|tsx)$/.test(p)).map((p) => fs.readFileSync(p, 'utf8')).join('\n');
const cssTxt = srcFiles.filter((p) => p.endsWith('.css')).map((p) => fs.readFileSync(p, 'utf8')).join('\n');
const scriptTxt = walk(SCRIPTS).map((p) => fs.readFileSync(p, 'utf8')).join('\n');

/* ---- 1) glob 模式 → 绝对化正则 ---- */
const globPats = [];
for (const f of srcFiles.filter((p) => /\.(ts|tsx)$/.test(p))) {
  const txt = fs.readFileSync(f, 'utf8');
  for (const m of txt.matchAll(/import\.meta\.glob\(\s*['"]([^'"]+)['"]/g)) {
    const dir = path.dirname(f);
    // 展开 {a,b} 再转义，最后把 * 变成"不含 / 的任意串"
    const expand = (p) => {
      const brace = /\{([^}]+)\}/.exec(p);
      if (!brace) return [p];
      return brace[1].split(',').flatMap((alt) => expand(p.replace(brace[0], alt)));
    };
    for (const pat of expand(m[1])) {
      const abs = path.resolve(dir, pat).split(path.sep).join('/');
      const re = new RegExp(
        '^' + abs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$',
      );
      globPats.push({ pat: m[1], re });
    }
  }
}

/* ---- 2) css url() ---- */
const cssUrls = new Set(
  [...cssTxt.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]),
);

const list = walk(ASSETS).filter((p) => !NOT_ASSET.test(p)).map((p) => path.relative(ROOT, p).split(path.sep).join('/'));

const rows = list.map((rel) => {
  const base = path.posix.basename(rel);
  const stem = base.replace(/\.[a-z0-9]+$/, '');
  /*
   * 【先判 glob / css，再判字面量】顺序不能反。
   * 这些素材是**按目录 glob 进来**的，文件名本身（`1.webp`、`trade.webp`）
   * 在代码里到处都是 —— 先判字面量会把 45 个文件全判成 literal，
   * 曲线看着更绿，实际上"没人 glob 这个目录"这种真问题会被淹没。
   * 先判 glob 才是在问"这个文件真的会被打进包吗"。
   */
  const abs = path.resolve(ROOT, rel).split(path.sep).join('/');
  const g = globPats.find((p) => p.re.test(abs));
  if (g) return { rel, tier: 'glob', where: g.pat };
  if ([...cssUrls].some((u) => path.resolve(SRC, u).split(path.sep).join('/') === abs)) {
    return { rel, tier: 'css' };
  }
  if (codeTxt.includes(rel) || codeTxt.includes(base) || new RegExp(`['"\`]${stem}['"\`]`).test(codeTxt)) {
    return { rel, tier: 'literal' };
  }
  if (scriptTxt.includes(base) || scriptTxt.includes(stem)) return { rel, tier: 'pipeline' };
  return { rel, tier: 'orphan' };
});

const count = (t) => rows.filter((r) => r.tier === t).length;

/*
 * 【硬守卫：管线中间件不许被 glob / css 接进运行时】
 * 判据顺序是"先 glob 再 pipeline"，所以中间件一旦被 glob 到，它会**安静地变成 glob 档、
 * 看着完全正常**——而代价是 379KB 直接进首屏（它比三片字体加起来还大）。
 * 所以这里反过来问一遍：这些文件有没有被任何 glob/css 命中？
 */
const PIPELINE_ONLY = ['src/assets/fonts/noto-serif-sc-subset.woff2'];
const leaked = PIPELINE_ONLY.filter((rel) => {
  const abs = path.resolve(ROOT, rel).split(path.sep).join('/');
  const byGlob = globPats.find((p) => p.re.test(abs));
  const byCss = [...cssUrls].some((u) => path.resolve(SRC, u).split(path.sep).join('/') === abs);
  return Boolean(byGlob || byCss);
});
if (leaked.length) {
  console.log('\n[LEAK] 管线中间件被前端接进了包（这些文件不该出现在任何 glob/css 里）：');
  for (const rel of leaked) console.log(`  ${rel}`);
  process.exitCode = 1;
}

const show = (t, note) => {
  const g = rows.filter((r) => r.tier === t);
  if (!g.length) return;
  console.log(`\n[${t}] ${g.length}   ${note}`);
  for (const r of g) console.log(`  ${r.rel}${r.where ? `   <- ${r.where}` : ''}`);
};

show('pipeline', '（只被 scripts/ 读：管线中间件，不该进 dist）');
show('orphan', '（真·零引用）');
console.log(
  `\nsrc/assets 合计 ${rows.length} 个文件：literal ${count('literal')} / glob ${count('glob')} / css ${count('css')} / pipeline ${count('pipeline')} / orphan ${count('orphan')}`,
);

if (count('orphan') > 0 || leaked.length > 0) {
  console.log('\n✗ 有素材没有任何读取路径，或管线中间件被接进了包 —— 见上面的 [orphan] / [LEAK]。');
  process.exitCode = 1;
} else {
  console.log('✓ 没有零引用素材，也没有管线件漏进包');
}
