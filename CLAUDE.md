# 給接手的 AI

## 第一次在新電腦開工：先還原交接包

`handoff/his-demo-handoff.zip` 裡有三樣不在 git 版控裡的東西。解壓縮後照下表放好，再開始工作：

| 壓縮檔裡的資料夾 | 放到哪裡 | 是什麼 |
|---|---|---|
| `claude-folder/` 裡的全部內容 | 專案根目錄的 `.claude/`（例如 `his-demo/.claude/launch.json`、`his-demo/.claude/skills/his-demo-round/`） | 預覽伺服器設定、「一輪」工作流程 skill（多日期冒煙測試腳本） |
| `memory/` 裡的全部 `.md` | 使用者家目錄下 `.claude/projects/<工作目錄代號>/memory/` | 工作筆記：使用者做過的決定、進度、規則 |
| `examples/mini-agent/` | 專案根目錄的 `examples/mini-agent/`，放好後在裡面跑 `npm install` | 參考範例（不影響主程式） |

**`<工作目錄代號>`**：Claude Code 啟動時所在資料夾的完整路徑，把 `:`、`\`、`/` 都換成 `-`。
例：在 `C:\work` 啟動 → `C--work`；在 `D:\code\his-demo` 啟動 → `D--code-his-demo`；在 `/home/me/his-demo` 啟動 → `-home-me-his-demo`。
不確定的話，看 `~/.claude/projects/` 底下哪個資料夾名稱對應目前的工作目錄。

**上傳前先設定作者**（repo 公開，不要用本名或公司信箱）：

```
git config user.name "x60346"
git config user.email "200198298+x60346@users.noreply.github.com"
```

還原後：
- 若 `memory/` 目標資料夾已有 `MEMORY.md`，把壓縮檔裡的 `MEMORY.md` 各行**加進去**，不要覆蓋。
- 筆記裡寫的路徑（例如 `C:\work\his-demo`）是舊電腦的，依新電腦位置理解即可。
- 先讀 `MEMORY.md` 和 `his-demo-status.md` 最後幾段，了解目前進度。

## 重要規則（筆記裡有細節，這裡列最關鍵的）

- 專案在**收尾階段**：不加新功能，只修 bug、統一規格、改善 UX、避免空白或卡住、修錯誤資料。
- 所有 UI 要符合 `docs/ui-guide.md`；`npm run check:ui` 要通過。
- 回覆使用者一律用繁體中文。
- 這個 repo 是**公開**的：不要放密碼、金鑰、個人資料，也不要放使用者其他專案的筆記。
- 開發：`npm install` → `npm run dev`（port 5180）。測試：`node scripts/smoke-flow.mjs`、`npm run check:seed`、`npm run check:ui`。

## 更新交接包

筆記或 `.claude/` 有重要變動、要換電腦前，重新打包 `handoff/his-demo-handoff.zip`（同樣只放 his-demo 相關筆記和通用偏好）。
