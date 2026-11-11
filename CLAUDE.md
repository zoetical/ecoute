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
- 视频托管（R2/OSS）+ 部署
- 兑换码现在是纯前端校验，视频地址未鉴权；量起来后换成 Worker 签名 URL
