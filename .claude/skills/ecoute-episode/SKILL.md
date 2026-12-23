---
name: ecoute-episode
description: "Écoute 法语精听站上新一期：用户给一个视频链接（YouTube 等），下载视频和法语字幕（作者字幕或 YouTube 自动生成的法语字幕，没有就 AI 转写）→ AI 断句、翻译、提重点词 → 生词释义 → 上传视频 → 部署上线 → 回复链接。也用于重做某一期、改免费/付费、删一期。触发词：做一期、上新、把这个视频做成一期、Écoute 加一期、给你个链接做一期。"
risk: medium
source: custom
---

# Écoute：给链接做一期

所有命令都在仓库根目录运行，开工前先读 `CLAUDE.md`。第一次用先按 `README.md` 装好环境。
线上是 Cloudflare Worker + D1 `ecoute-db` + R2 `ecoute-media`。下面的 `<域名>` 换成自己的网址（见 `wrangler.jsonc`）。

## 0. 开工前确认

缺什么一次问完，别分几轮问：
- **链接**：必需。
- **免费还是付费**：默认付费。免费期只用来试学引流。

下面这些自己定，不用问：
- **slug**：法语标题的前 2–4 个词，小写 ASCII，用连字符连接。不能和 `data/episodes.json` 里已有的重复。
- **标题**：视频原标题，去掉 emoji、【】和频道名，保留法语。
- **博主**：频道名。

视频超过 30 分钟时，先提醒用户（做期更慢，看的人也费流量），用户说继续就继续。

## 1. 下载视频和字幕

```bash
python3 tools/fetch_source.py "<URL>" --slug <slug>
```

文件存进 `.cache/<slug>/src/`：`video.mp4`、`subs.srt`、`info.json`。输出 JSON 里 `subs` 的值有三种：
- `manual:fr…`：作者上传的法语字幕，最好。
- `auto:fr-orig`：YouTube 自动生成的法语原声字幕，可以用。断句和标点交给下一步的 AI 修。
- `null`：没有可用的法语字幕。用 **11labs-stt** skill 转写 `.cache/<slug>/src/video.mp4`，导出 SRT（`--additional-formats-json '[{"format":"srt"}]'`），把 SRT 复制成 `.cache/<slug>/src/subs.srt`。

只做法语原声视频。`info.json` 里的 `language` 不是 `fr` 就停下，告诉用户。

## 2. 做期

```bash
python3 tools/make_episode.py .cache/<slug>/src/video.mp4 .cache/<slug>/src/subs.srt \
  --slug <slug> --title "<法语标题>" --creator "<博主>" [--free]
python3 tools/enrich_vocab.py <slug>
python3 tools/make_parts.py <slug>
```

- **分段**：`make_parts.py` 按话题把一期切成几段，每段 2–8 分钟，带中文小标题。赞助广告单独成段，标 `"ad": true`。
  - AI 不可用时，Claude 自己读句子，写成 `[{"first": 句号, "title": "...", "ad": false}, ...]`，再用 `--file` 应用。
  - 学员点进一期先看到段落列表，`?p=N` 只播第 N 段，`?p=all` 看整期。

- **不要加 `--copy`。** YouTube 常给 AV1 或 VP9 格式，很多 iPhone 播不了。默认会转成 720p H.264。
- **AI 额度**：需要 `GOOGLE_API_KEY`（环境变量）。Gemini 免费档每个模型每天 20 次，脚本会自动换模型。
  - 全部返回 429 时，用 `LLM=kimi` 重跑（要 Kimi 余额）。
  - 都用不了时，Claude 自己写剩下的部分，不用等第二天。这样会占用户的 Claude 额度。
    - **句子**：按 `make_episode.py` 里 PROMPT 的规则，每块写成 `.cache/<slug>/<起始字幕号>.json`。字段是 `start`、`end`、`fr`、`zh`、`words`、`_c`，可以参照已有的块。
    - **重跑**：块写齐以后用 `GOOGLE_API_KEY=none` 重跑 make_episode。这样不会调用 AI，所以中文标题、简介、难度会是空的，要手动补进 `data/<slug>.json` 和 `episodes.json`。
    - **生词卡**：写成 `.cache/<slug>/vocab2-<偏移>.json`，每份 60 个，顺序和 enrich_vocab 里的一样，然后再跑 enrich_vocab。
- **中断了直接重跑。** 两个脚本都按块缓存在 `.cache/<slug>/`，已经做完的块不会重新调用 AI。
- **话题**：尽量复用 `episodes.json` 里已有的话题，资料库的「话题视图」才归得到一起。AI 给的话题不合适时，用 `--topic` 改。

## 3. 上线前自查

```bash
python3 - <<'EOF'
import json; slug = "<slug>"
d = json.load(open(f"data/{slug}.json")); s = d["sentences"]
print(d["title_zh"], d["level"], d["topic"], d["count"], "句", d["duration"], "秒", "免费" if d["free"] else "付费")
print("问题句:", [x["i"] for x in s if not x["zh"] or x["end"] <= x["start"]][:20])
EOF
```

- 句数大约是「时长（秒）÷ 3 到 6」。语速快、一句话很长的博主会接近 ÷ 6。
- 问题句的列表应该是空的。不是空的就先修，或者重跑那一块。

## 4. 上线

```bash
npx wrangler r2 object put ecoute-media/media/<slug>/video.mp4 --file media/<slug>/video.mp4 --content-type video/mp4 --remote
npx wrangler r2 object put ecoute-media/media/<slug>/cover.jpg --file media/<slug>/cover.jpg --content-type image/jpeg --remote
npx wrangler deploy
```

## 5. 检查线上

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<域名>/data/<slug>.json               # 付费 401，免费 200
curl -s -o /dev/null -w "%{http_code}\n" -r 0-1 https://<域名>/media/<slug>/video.mp4  # 付费 401，免费 206
curl -s -o /dev/null -w "%{http_code}\n" https://<域名>/media/<slug>/cover.jpg         # 200
```

## 6. 收尾

- **提交代码**：
  - 运行 `git add data/ && git commit` 再 `git push`。提交信息写 `Episode: <slug>`。
  - `media/` 和 `.cache/` 已在 gitignore 里，不会进 git。
- **清理**：删掉 `.cache/<slug>/src/video.mp4`。这是原始下载，几百 MB，`media/<slug>/` 里已经有转码后的版本。
- **回复用户**：
  - 写清楚法语标题、中文标题、难度、话题、句数、时长、免费还是付费，附链接 `https://<域名>/learn.html?ep=<slug>`。
  - 付费期要提醒：登录并兑换以后才看得到。

## 改已有的期

- **改免费或付费**：把 `data/episodes.json` 和 `data/<slug>.json` 里的 `free` 改掉，再 `npx wrangler deploy`，然后提交。
- **重做一期**：删掉 `.cache/<slug>/` 下面的 `*.json` 缓存，从第 2 步重跑。
- **删一期**：先跟用户确认。然后：
  1. 从 `episodes.json` 里移除这一期，删掉 `data/<slug>.json`。
  2. 删 R2 上的视频：`npx wrangler r2 object delete ecoute-media/media/<slug>/video.mp4 --remote`，封面同理。
  3. 运行 `npx wrangler deploy`，然后提交。
