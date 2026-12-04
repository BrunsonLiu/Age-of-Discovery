/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    container: {
      center: true,
    },
    extend: {
      /*
       * 【0~100 全部整数都算合法透明度】
       * Tailwind 3 默认的 opacity 刻度是 0/5/10/20/25/30/40/50/60/70/75/80/90/95/100。
       * 写一个不在刻度里的值（`bg-gold-700/12`），整条 `bg-*` 会被**静默丢弃** ——
       * 不报错、不警告，只是那层底色没了。本项目就踩过：桩位（/92）与
       * 成就已得卡的底（/12）都没打出来，看起来"怎么调都不生效"。
       * 这里把 0..100 补齐，任何整数透明度都能用；JIT 只生成真正用到的，体积不变。
       */
      opacity: Object.fromEntries(
        Array.from({ length: 101 }, (_, i) => [String(i), String(i / 100)]),
      ),
      colors: {
        ocean: {
          50: '#e8f0f8',
          100: '#c5d9ed',
          200: '#9ebde0',
          300: '#6d9bd0',
          400: '#4a80c2',
          500: '#2d5fa8',
          600: '#1a3f6e',
          700: '#1a2a3a',
          800: '#111d2b',
          900: '#0a1219',
        },
        gold: {
          50: '#fdf6e3',
          100: '#f8e8b8',
          200: '#f0d88a',
          300: '#e5c35c',
          400: '#d4a838',
          500: '#c9a96e',
          600: '#b08d3a',
          700: '#8a6c2a',
          800: '#654d1e',
          900: '#3f3012',
        },
        parchment: {
          50: '#faf6ed',
          100: '#f4e4c1',
          200: '#edd4a0',
          300: '#e0be78',
          400: '#d0a050',
          500: '#b8863a',
          600: '#96692c',
          700: '#704e22',
          800: '#4d3518',
          900: '#2b1e0e',
        },
        /*
         * 【说明文字用"淡墨"，不用金】
         * 全站 87% 的有色文字落在橙金区（实测港口面板 137/157）—— 金色同时干四件事：
         * 正文、可点、数值、装饰。结果"什么能点"只能靠描边猜。
         * 这一档是羊皮纸 60% 的暖灰（≈#9f937c，压在 #14100b 上 6.0:1），
         * 专门给"读了有用的解释"，让金色回到"可点 / 可算 / 可得"上。
         * 35% 那档太淡（3.2:1，12px 不合格），不提供。
         */
        ink: {
          muted: 'rgba(244, 228, 193, 0.60)',
        },
        danger: {
          50: '#fce8e4',
          100: '#f5c4ba',
          200: '#e89a8a',
          300: '#d46a55',
          400: '#b8432e',
          500: '#8b2500',
          600: '#6e1d00',
          700: '#521600',
          800: '#380f00',
          900: '#1f0900',
        },
        safe: {
          50: '#e8f5e4',
          100: '#c4e4ba',
          200: '#9ad08a',
          300: '#6ab855',
          400: '#5f9440',
          500: '#2d5a27',
          600: '#23481e',
          700: '#1a3616',
          800: '#12240e',
          900: '#0a1307',
        },
      },
      fontFamily: {
        /*
         * 【为什么必须给中文衬线，而且不能留 cursive】
         * Pirata One 没有中文字形。原来栈里只有 `cursive` 兜底 ——
         * Windows 上 cursive = **KaiTi（楷体）**，于是所有 font-pirate 的中文
         * （主按钮「翻开日志」、舰队名、面板标题、生涯总结三行）都由楷体绘制：
         * 一张羊皮纸海图配楷体书名，就是那股廉价感的来源。
         * CDP 实测（CSS.getPlatformFontsForNode）：「翻开日志」→ KaiTi(custom=false)。
         *
         * 注意 `.pirate-title` 这个 CSS 类上一轮已经修过，但**工具类 font-pirate
         * 是另一条路**，两处都得改 —— 只改一处会留下"标题对了、按钮还是楷体"。
         * 拉丁仍走 Pirata One，汉字落到自托管子集（Noto Serif SC）。
         */
        pirate: ['"Cinzel"', '"Noto Serif SC"', 'serif'],
        // 中文字形不在 Crimson Text 里，必须显式给一个中文衬线，
        // 否则回退到浏览器默认 serif（Windows = 宋体 SimSun，小字发虚）
        serif: ['"Crimson Text"', '"Noto Serif SC"', 'Georgia', 'serif'],
        /*
         * 【数字用 Georgia，不用 Crimson Text】
         * 第一版把 mono 换成了 Crimson Text + `tabular-nums`，想既去掉 Consolas
         * 又保住衬线。截图发现**数字还是参差**：Crimson Text 的 GSUB 里只有
         * ccmp/dnom/frac/liga/locl/numr —— **没有 lnum，也没有 tnum**。
         * 也就是说它排的是旧式数字（3/4/5/7/9 下沉），而那两个 CSS 属性
         * 在这份字体上全是空转。价格列 85 / 137 / 371 的基线高低不齐，
         * 账本读起来像手写。
         *
         * Georgia 是系统衬线里少见的"真·等高 + 等宽数字"：字形气质与 Crimson
         * 接近（都是过渡期衬线），不用多下载一个文件，且中文会自动回落到
         * Noto Serif SC（Georgia 没有汉字）。
         * 类名仍是 font-mono，30 处调用一行都不用动。
         */
        mono: ['Georgia', '"Crimson Text"', '"Noto Serif SC"', 'serif'],
      },
      // 时长与曲线对齐 src/utils/motion.ts 的 DURATION/EASE_* 档位
      // （config 是 JS 无法 import TS，改动需同步）
      animation: {
        'ship-sway': 'shipSway 3s ease-in-out infinite',
        'pulse-gold': 'pulseGold 2s ease-in-out infinite',
        'fog-clear': 'fogClear 2s ease-out forwards',
        'slide-in-left': 'slideInLeft 380ms cubic-bezier(0.32, 0.72, 0, 1) forwards',
        'slide-in-right': 'slideInRight 380ms cubic-bezier(0.32, 0.72, 0, 1) forwards',
        'fade-in-up': 'fadeInUp 380ms cubic-bezier(0.32, 0.72, 0, 1) forwards',
        'shimmer': 'shimmer 2s linear infinite',
        'slide-in-right': 'slideInRightToast 380ms cubic-bezier(0.32, 0.72, 0, 1) forwards',
        'slide-out-right': 'slideOutRightToast 380ms cubic-bezier(0.4, 0, 1, 1) forwards',
        'fade-in-scale': 'fadeInScale 280ms cubic-bezier(0.34, 1.32, 0.64, 1) forwards',
        'res-pulse': 'resPulse 1.1s ease-in-out infinite',
      },
      keyframes: {
        shipSway: {
          '0%, 100%': { transform: 'rotate(-2deg)' },
          '50%': { transform: 'rotate(2deg)' },
        },
        pulseGold: {
          '0%, 100%': { boxShadow: '0 0 5px rgba(201,169,110,0.4)' },
          '50%': { boxShadow: '0 0 20px rgba(201,169,110,0.8)' },
        },
        fogClear: {
          '0%': { opacity: '0', filter: 'blur(10px)' },
          '100%': { opacity: '1', filter: 'blur(0px)' },
        },
        slideInLeft: {
          '0%': { transform: 'translateX(-100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        fadeInUp: {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        slideInRightToast: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideOutRightToast: {
          '0%': { transform: 'translateX(0)', opacity: '1' },
          '100%': { transform: 'translateX(100%)', opacity: '0' },
        },
        fadeInScale: {
          '0%': { transform: 'scale(0.9)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        resPulse: {
          '0%, 100%': { transform: 'scale(1)', opacity: '1' },
          '50%': { transform: 'scale(1.28)', opacity: '0.72' },
        },
      },
    },
  },
  plugins: [],
};
