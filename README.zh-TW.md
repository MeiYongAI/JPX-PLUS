<p align="center"><a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <strong>繁體中文（台灣）</strong> | <a href="README.zh-HK.md">繁體中文（香港）</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="assets/jpx-plus-icon.svg" width="80" height="80" alt="JPX-PLUS"></p>

# JPX-PLUS

以 JPX 為基礎的 HentaiVerse 增強腳本：管理多套設定、編輯戰鬥規則、分享方案，並在電腦或手機上查看戰鬥統計。

**特別感謝原版 JPX 作者[闯关弟子](https://forums.e-hentai.org/index.php?showuser=4802944)。** JPX-PLUS 建立在他的成果之上，沒有他創作並分享 JPX，就沒有今天的 JPX-PLUS。

**[安裝 JPX-PLUS](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS.user.js)** · **[互動預覽](https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&page=configs)** · [更新內容](CHANGELOG.md#简体中文)

**2026.12.06** 修改並儲存正在使用或已分配的策略時會自動更新並套用，且在自動模式下套用或更新單組場景策略也會保持自動選擇。 [場景策略](docs/scene-strategies.md#简体中文) · [升級說明](docs/upgrading.md#简体中文)。

## 安裝

1. 透過腳本管理器安裝 JPX-PLUS，然後重新整理 HentaiVerse。
2. 主腳本內建英文。若要使用其他語言，請另外啟用**一個**語言包：

[简体中文](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS-ZhCN.user.js) · [繁體中文（台灣）](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS-ZhTW.user.js) · [繁體中文（香港）](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS-ZhHK.user.js) · [日本語](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS-Ja.user.js) · [한국어](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/JPX-PLUS-Ko.user.js)

請一併更新主腳本及使用中的語言包。各腳本已設定 GitHub 更新網址，自動檢查會依照腳本管理器的設定執行。

**設定管理與商店已整合至主腳本，不必另外安裝商店外掛。** 從原版 JPX 轉過來？請參考[升級說明（簡體中文）](docs/upgrading.md#简体中文)。

**怪物資訊已內建。** 在基本設定啟用**顯示怪物種類、攻擊類型及戰力**並儲存，不必另裝資料庫腳本。資料由 [Sukka 怪物資料庫](https://hv-monster.skk.moe/)提供。[快取與相容性](docs/monster-database.md)。

**主站與 alt 共用資料。** 同一份腳本安裝會共用設定、已完成的戰鬥紀錄及每日耐力。更新後請在非戰鬥狀態分別開啟兩個站點一次；舊資料可在統計頁的資料管理中還原。[遷移說明](docs/alt-shared-data-2026-11-08.md)。

## 設定管理

同一流派、戰鬥場景與世界可以儲存多套方案。**我的設定**用來儲存、重新命名、篩選及排序；點選**編輯**，即可開啟獨立的規則編輯頁。

**場景策略**依世界、流派及場景分配規則，未單獨分配時使用通用規則。固定規則可按**恢復自動選擇**退出。[選擇規則](docs/scene-strategies.md#简体中文) · [場景預覽](https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&page=scenes)。

<table>
<tr><th width="50%">我的設定</th><th width="50%">規則編輯</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=configs&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-configs-dark.png"><img src="docs/images/desktop-configs.png" width="100%" alt="我的設定"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=rules&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-rules-dark.png"><img src="docs/images/desktop-rules.png" width="100%" alt="規則編輯"></picture></a></td></tr>
</table>

- 在自動模式下，**套用**會將單組策略分配到對應流派與場景並保持自動選擇；若要固定所有流派和場景，請點選**更多 → 固定這組規則**。在固定模式下，**套用**會切換到所選規則，所有流派都會使用它。點選**恢復自動選擇**即可重新依裝備選擇規則。**使用中**標示目前生效的規則，**目前流派**標示與裝備流派相符的設定。
- 編輯頁的**儲存**會同時更新已儲存的副本並立即套用到正在使用或已分配的場景，保持目前的選擇模式。
- 在**場景策略**選擇世界，展開人格即可查看每套裝備綁定的設定。點選套裝，在清單下方變更設定並儲存。選擇**依流派和場景選擇**並儲存即可解除綁定。自動模式下，同流派的套裝共用各場景的規則。
- 也可以透過**更多 → 綁定套裝**將同一份設定綁定到多套裝備。在遊戲中換上已綁定的套裝時，就會套用對應設定。由套裝綁定啟用的單組規則，換成未綁定的套裝後會恢復依場景自動選擇。手動固定的規則會在未綁定的套裝上繼續使用。
- 彩色標籤依設定中的規則群組產生，用來區分流派、世界、戰鬥類型與屬性，淺色及深色主題都有對應配色。可依世界、流派、場景或類型篩選，也能用名稱與標籤搜尋。支援依類型、更新時間、名稱排序，或拖曳調整順序。
- **更多 → 刪除**會先顯示哪些地方正在使用這份設定，選擇**清除關聯並刪除**後，清除關聯並刪除已儲存的副本。
- 支援匯入原版 JPX 設定檔。匯出可選擇**目前使用**、**完整設定**或**自選規則**。場景分配保存在 PLUS 設定庫中，不包含於原版 JPX 匯出檔。

<details>
<summary>套裝綁定與匯出規則</summary>

<table>
<tr><th width="50%">套裝綁定</th><th width="50%">匯出規則</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=bindings&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-bindings-dark.png"><img src="docs/images/desktop-bindings.png" width="100%" alt="套裝綁定"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=export&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-export-dark.png"><img src="docs/images/desktop-export.png" width="100%" alt="匯出規則"></picture></a></td></tr>
</table>

</details>

### 商店與分享

不必登入就能瀏覽及下載。先將商店裡的設定儲存至**我的設定**，再自行決定何時套用。登入 GitHub 後，可分享已儲存的設定，並在**已分享**中管理。

設定詳情下方可查看留言。登入 GitHub 後可發布、編輯或刪除自己的留言，刪除前須確認。

支援 1 至 5 星評分，不必寫留言。每個 GitHub 帳號對同一份設定只計一票，可改分或撤回。商店顯示平均分與評分人數。

下載次數包含儲存成功與開始下載檔案，同一瀏覽器對同一份設定每個 UTC 日最多計一次，不必登入。只傳送匿名去重識別碼，不傳送 GitHub 身分或設定內容。統計失敗不影響下載。

GitHub 登入會自動續期，登出前須再次確認。從舊版更新後可能需要重新登入一次。[登入說明](docs/store-authentication.md#简体中文)。

<table>
<tr><th width="50%">商店</th><th width="50%">已分享的設定</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=store&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-store-dark.png"><img src="docs/images/desktop-store.png" width="100%" alt="商店"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=shared&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-shared-dark.png"><img src="docs/images/desktop-shared.png" width="100%" alt="已分享的設定"></picture></a></td></tr>
</table>

你可以更新同一份分享、查看審核結果、下架，或將已下架的提交從自己的清單移除。更新審核期間，先前通過審核的版本仍可下載。更新分享不會自動取代其他玩家已儲存的副本。

提交的內容會在 GitHub 公開。審核只檢查格式，以及裝置與資料安全，不評斷戰鬥策略。程式碼與可疑內容須經 AI 安全審核及維護者核准。[審核政策（英文）](https://github.com/MeiYongAI/JPX-PLUS-Configs#how-sharing-works)。

## 介面預覽

[**淺色主題**](https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&theme=light&page=configs) · [**深色主題**](https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&theme=dark&page=configs) · [電腦與手機預覽](https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&page=configs)

可切換主題、語言及裝置，比較同一頁面的效果。截圖使用實際腳本介面與離線範例資料；截圖及互動預覽目前提供英文、簡體中文介面。

<table>
<tr><th width="50%">我的設定</th><th width="50%">商店</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=configs&amp;device=mobile"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/mobile-configs-dark.png"><img src="docs/images/mobile-configs.png" width="100%" alt="我的設定"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=store&amp;device=mobile"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/mobile-store-dark.png"><img src="docs/images/mobile-store.png" width="100%" alt="商店"></picture></a></td></tr>
</table>

手機版的篩選可在搜尋框旁展開，項目操作保持精簡，設定頁只保留一個返回按鈕。HVUT 齒輪選單內提供設定與統計入口；沒有齒輪選單的觸控頁面，則保留 JPX-PLUS 懸浮入口。

<details>
<summary>設定、統計與戰鬥結算</summary>

<table>
<tr><th width="50%">基本設定</th><th width="50%">統計配色</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=settings&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-settings-dark.png"><img src="docs/images/desktop-settings-light.png" width="100%" alt="基本設定"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=colors&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-stats-settings-dark.png"><img src="docs/images/desktop-stats-settings.png" width="100%" alt="統計配色"></picture></a></td></tr>
</table>

<a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=records&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-records-dark.png"><img src="docs/images/desktop-records.png" width="100%" alt="戰鬥統計"></picture></a>

<table>
<tr><th width="50%">戰鬥明細</th><th width="50%">戰鬥結算</th></tr>
<tr><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=detail&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-detail-dark.png"><img src="docs/images/desktop-detail.png" width="100%" alt="戰鬥明細"></picture></a></td><td valign="top"><a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=final&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-final-dark.png"><img src="docs/images/desktop-final.png" width="100%" alt="戰鬥結算"></picture></a></td></tr>
</table>

<a href="https://meiyongai.github.io/JPX-PLUS/?lang=zh-CN&amp;page=panel&amp;device=desktop"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/control-panel-dark.png"><img src="docs/images/control-panel.png" width="100%" alt="懸浮控制面板"></picture></a>

</details>

## 戰鬥統計與操作

- 篩選紀錄、查看單場戰鬥明細，並將統計複製或下載為圖片。
- 紀錄頁的頂欄提供按日彙總、篩選、顯示項目、圖片及清理入口。
- 顯示項目依分類選擇，變更會自動儲存並由主站與 alt 共用；保留自訂名稱、顏色及順序。
- 統計頁的資料管理集中提供匯入、匯出、還原及範圍清理；刪除前須確認。
- 自訂可拖曳控制面板及統計配色，支援即時預覽與淺色、深色主題。
- 編輯戰鬥規則、條件及快捷鍵，支援復原與重做。

| 預設快捷鍵 | 功能 |
| --- | --- |
| <kbd>M</kbd> | 開始或暫停自動戰鬥操作 |
| <kbd>,</kbd> | 開啟設定 |
| <kbd>Z</kbd> | 開啟戰鬥統計 |

已同步原作者於 2026 年 11 月 5 日新增的雙手預設規則。既有設定不會被覆寫；若要載入預設規則，請在規則編輯頁開啟雙手設定，使用**重設規則**。儲存副本不等於套用，仍須自行套用。原版為 300 級以下角色啟用的安全模式，也不保證不會戰敗。

預設會保留戰鬥結算頁。啟用**基本設定 → 戰鬥操作 → 自動結束戰鬥**後，會先儲存統計，再自動點選遊戲的離開按鈕，不會開始下一場戰鬥。若儲存失敗，會保留結算頁。

不包含自動開戰、每日簽到及大廳任務排程。若其他腳本在 AJAX 換輪後停止運作，可至基本設定關閉此選項；AJAX 換輪不會重新載入其他使用者腳本。

## 搭配使用

| 附加工具 | 安裝 | 討論 |
| --- | --- | --- |
| HentaiVerse 深色主題 · Stylus | [UserCSS](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/HV-Dark.user.css) | [論壇](https://forums.e-hentai.org/index.php?showtopic=302930) |
| E-Hentai 論壇深色主題 · Stylus | [UserCSS](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/E-Hentai-Forums-Dark.user.css) | [論壇](https://forums.e-hentai.org/index.php?showtopic=302931) |
| HentaiVerse 中文翻譯 | [使用者腳本](https://raw.githubusercontent.com/MeiYongAI/JPX-PLUS/main/HentaiVerse-Chinese.user.js) | [中文討論串](https://forums.e-hentai.org/index.php?showtopic=302932) |

以上工具均需另外安裝。遊戲中文翻譯與 JPX-PLUS 語言包是不同的腳本。[截圖、安裝方式與致謝（簡體中文）](docs/addons.zh-CN.md)。

## 問題回報與開發

[Issues](https://github.com/MeiYongAI/JPX-PLUS/issues) 接受英文或中文回報。請附上腳本版本、瀏覽器、所在世界及重現步驟，並先移除截圖與匯出設定中的私人資訊。

開發相關請看[原始碼、建置與離線測試（英文）](docs/development.md)。安裝後仍是單一、可獨立運作的使用者腳本；遊戲中不會載入開發模組或測試套件。
