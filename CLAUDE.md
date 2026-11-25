# Écoute — 法语精听资料库

参考 vel.yueshu365.com 的学习端。静态前端（无 build）+ Cloudflare Worker（账号 / 兑换码 / 同步 / 付费内容鉴权），视频自托管在 R2。

- `index.html` 资料库列表；`learn.html?ep=<slug>` 学习页（`learn.js`）：双语 / 盲听 / 挖空 / 听写 / 跟读，单句循环，生词本
- `login.html` 登录 / 注册；`auth.js` 账号菜单（我的权益 / 兑换学习资源 / 绑定手机号 / 修改密码 / 退出）+ 学习数据同步（localStorage ⇄ D1）
- `worker.js` 接口 `/api/*`；付费期的 `data/<slug>.json` 和 `media/<slug>/*` 要登录且已兑换（`free: true` 的期不用登录）
- D1 `ecoute-db`（表结构 `schema.sql`），R2 `ecoute-media`，绑定在 `wrangler.jsonc`
- `data/episodes.json` 目录；`data/<slug>.json` 每期句子 + 翻译 + 重点词
- `media/<slug>/` 视频和封面（gitignore，上线放 R2，经 Worker 读）

## 做一期
给链接一条龙（下载 → 做期 → 上线）的完整流程在 skill `ecoute-episode`。下载：
    python3 tools/fetch_source.py URL --slug xxx   # → .cache/xxx/src/{video.mp4,subs.srt,info.json}；优先作者字幕，其次 YouTube 自动生成的法语原声字幕
    python3 tools/make_episode.py VIDEO.mp4 SUBS.srt --slug xxx --title "Titre" --creator "博主名" [--topic 穿搭] [--free]
需要 GOOGLE_API_KEY（Gemini 断句 + 翻译 + 提词）。然后 `tools/enrich_vocab.py <slug>`（音标/释义/例句/CEFR/7 种词类颜色）。

## 上线一期
    npx wrangler r2 object put ecoute-media/media/<slug>/video.mp4 --file media/<slug>/video.mp4 --content-type video/mp4 --remote   # cover.jpg 同理
    npx wrangler deploy

## 账号后台（加 --local 操作本地库）
    python3 tools/admin.py codes 20 [--days 365]   # 生成兑换码，默认永久；明文追加到 codes.local.csv（不进 git）
    python3 tools/admin.py users
    python3 tools/admin.py reset 用户名或手机号 新密码
    python3 tools/admin.py grant 用户名 365|forever

## 本地预览
    npx wrangler dev --port 4173   # 本地 D1/R2 在 .wrangler/state
首次：`npx wrangler d1 execute ecoute-db --local --file schema.sql`，再用 `r2 object put ... --local` 放视频。

## 备注
- 线上：https://adolist.com （www 同）；workers.dev 已关（国内打不开）
- YouTube 自动字幕：`yt-dlp --write-auto-subs --sub-langs fr-orig --sub-format json3` → `tools/json3_to_srt.py`
- Gemini 免费档每模型每天 20 次且慢；`LLM=kimi` 可切 Kimi（需余额）
- 忘记密码 = 用户找客服，`admin.py reset`；绑定手机号不发短信验证
- R2 的 r2.dev 公开地址已关（2026-11-16），视频只能经 Worker 鉴权拿；别再打开
- 一个账号最多同时 2 台设备（`worker.js` 的 `MAX_DEVICES`），第 3 台登录会挤掉最早的；登录连错 5 次锁 10 分钟，兑换码连错 10 次锁 1 小时
- 退款/封号：`admin.py grant 用户名 0` 收回权益
