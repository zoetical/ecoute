# Écoute

法语精听网站：长 vlog 逐句播放，双语 / 盲听 / 挖空 / 听写 / 跟读，带生词卡、分段、账号和兑换码。

没有构建步骤：静态前端 + Cloudflare Worker（账号、付费内容）+ D1（数据库）+ R2（视频）。

## 用 Claude Code 搭（推荐）

克隆仓库，在文件夹里打开 Claude Code，然后说：

> 按 README 帮我搭一个自己的 Écoute

装好以后，给它一个法语视频链接，说「做一期」就行。流程写在 `.claude/skills/` 里，Claude Code 会自动读到：

| skill | 用途 |
|---|---|
| `ecoute-episode` | 从视频链接到上线的完整流程 |
| `youtube-download` | 下载视频和字幕 |
| `11labs-stt` | 视频没有法语字幕时，语音转文字并生成 SRT |

## 需要准备

- Node.js 22+、Python 3.10+、ffmpeg、yt-dlp、[Deno](https://deno.com)（yt-dlp 下载 YouTube 要用）

      brew install node python ffmpeg yt-dlp deno

- [Cloudflare](https://dash.cloudflare.com) 账号，并开通 R2
- `GOOGLE_API_KEY`：Gemini 的 key，用来断句、翻译、提生词。[在这里申请](https://aistudio.google.com/apikey)
- 可选 `ELEVENLABS_API_KEY`：只有视频没有字幕时才用，另外要 `pip install requests`

key 放在环境变量里，不要写进仓库。

## 搭自己的一份

1. 清空原来的课程（视频不在仓库里，留着也播不了）：

       rm data/*.json && echo '[]' > data/episodes.json

2. 登录 Cloudflare，建数据库和视频存储：

       npx wrangler login
       npx wrangler d1 create ecoute-db
       npx wrangler r2 bucket create ecoute-media

3. 改 `wrangler.jsonc`：
   - `database_id` 换成上一步输出的 id。
   - `routes` 换成自己的域名。没有域名就删掉 `routes` 这一行，改成 `"workers_dev": true,`。

4. 建表，然后上线：

       npx wrangler d1 execute ecoute-db --remote --file schema.sql
       npx wrangler deploy

5. 做第一期，见 `.claude/skills/ecoute-episode/SKILL.md`。

本地预览、生成兑换码、管理用户的命令都在 `CLAUDE.md`。

## 视频版权

视频属于原博主。公开发布或收费之前，先取得授权。
