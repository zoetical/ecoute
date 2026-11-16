# Écoute — 法语精听资料库

参考 vel.yueshu365.com 的学习端。纯静态站（无 build），视频自托管。

- `index.html` 资料库列表；`learn.html?ep=<slug>` 学习页（`learn.js`）：双语 / 盲听 / 挖空 / 听写 / 跟读，单句循环，生词本（localStorage）
- `data/episodes.json` 目录；`data/<slug>.json` 每期句子 + 翻译 + 重点词；`data/codes.json` 兑换码 SHA-256
- `media/<slug>/` 视频和封面（gitignore，上线时放对象存储）

## 做一期
    python3 tools/make_episode.py VIDEO.mp4 SUBS.srt --slug xxx --title "Titre" [--free]
需要 GOOGLE_API_KEY（Gemini 断句 + 翻译 + 提词）。

## 兑换码
    python3 tools/gen_codes.py 20   # 明文写入 codes.local.csv（不进 git）

## 本地预览
    node tools/serve.js   # http://localhost:4173

## 待办
- 线上：https://ecoute.zmzoetical.workers.dev （`npx wrangler deploy`）；媒体在 R2 桶 `ecoute-media`，公开地址写在 `config.js`
- 新一期上线：`make_episode.py` → `tools/enrich_vocab.py <slug>`（给重点词补音标/释义/例句/CEFR/类型(7 种颜色)，单词卡用）→ `npx wrangler r2 object put ecoute-media/media/<slug>/video.mp4 --file media/<slug>/video.mp4 --content-type video/mp4 --remote`（cover.jpg 同理）→ `npx wrangler deploy`
- YouTube 自动字幕：`yt-dlp --write-auto-subs --sub-langs fr-orig --sub-format json3` → `tools/json3_to_srt.py`
- Gemini 免费档每模型每天 20 次且慢；`LLM=kimi` 可切 Kimi（需余额）
- 兑换码现在是纯前端校验，视频地址未鉴权；量起来后换成 Worker 签名 URL
