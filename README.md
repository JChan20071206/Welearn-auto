# AutoLearn — WElearn 自动学习助手

> **原作者：sysu2026 级 馒头**
> **二次开发：JChan**（v2.0 → v2.4：界面重构、账号区、进度视图常驻、稳定性收口、打勾表格题、刷完自动补学时、词库题填答修复等）

把 welearn（sflep）课程目录里未完成的学习项逐条打开：自动播放音视频、自动填写并提交客观题（选择 / 判断 / 填空 / 配对 / 下拉 / 打勾表格），问答题按答案库作答。处理完回目录继续下一项，**不设时间上限**，点「开始」就一路刷到所选单元没有可做的题为止。

界面是本机上的一个独立窗口（操作盘 / 运行过程 / 进度视图 / 日志），不再用黑窗口菜单，运行过程也不往屏幕上刷命令。

---

## ⬇ 下载

**[AutoLearn.exe（最新版，双击即用）](https://github.com/JChan20071206/Welearn-auto/releases/latest/download/AutoLearn.exe)**

链接永远指向最新版，不需要关心版本号；历史版本与命令行版见 [Releases](https://github.com/JChan20071206/Welearn-auto/releases)。

免安装：把 exe 放到任意有写权限的目录（例如 `D:\AutoLearn`），双击运行。
不需要装 Node.js / Python / .NET / VC++ 运行库；首次运行会在同目录生成 `config.json`、`data\`、`logs\`、`profile\`。

---

## 声明

- 本项目仅用于学习自动化技术（CDP 浏览器驱动、Node SEA 打包等）与个人效率工具研究。
- 使用前请自行确认所在学校 / 课程对自动化工具的规定，因使用本工具产生的一切后果由使用者自行承担。
- 二次开发版本与原作者的原始版本可能在行为与界面上存在差异，issue 请先在本仓库提出。

---

## 功能

| 能力 | 说明 |
|---|---|
| 自动作答 | 选择、判断、填空、配对、下拉、打勾表格题；问答题走「答案库 → 平台 Key 参考句」 |
| 音视频 | 自动播放并可 16 倍速；可选「自然停留模式」按原速播完 + 提交前随机停留 |
| 平台目录为准 | 本地记为「已提交」但平台没打勾的项不会被永久跳过；队列跑完自动对账补刷一次 |
| 统计口径诚实 | 单元卡片显示「已打勾 / 目录总数」，分母含老师**未开放**的项（如 30/33），并单独标注「3 未开放」 |
| 进度视图 | 常驻的热力图（单元 × 小节），登录后自动加载，只保留「刷新」 |
| 账号区 | 登录 → 自动列出账号下课程（点一门即切换）→ 可退出登录 |
| 断点续跑 | 进度原子写入 `data/done.json`；中途终止或关窗口，下次接着未打勾的继续 |
| 新手引导 | 首次打开自动弹「三步开始」：登录 → 选课 → 开始 |

---

## 运行环境

- Windows 10 / 11（64 位）
- Microsoft Edge 或 Google Chrome（自动查找，也可在 `config.json` 指定 `browserPath`）
- **exe 版**：不需要装 Node.js / Python / .NET / VC++ 运行库，自带运行时
- **源码版**：Node.js 22+
- 解压 / 克隆目录要有写权限（不要放 `Program Files`）

---

## 快速开始

### 方式一：直接用 exe（推荐）

1. [下载 AutoLearn.exe](https://github.com/JChan20071206/Welearn-auto/releases/latest/download/AutoLearn.exe)，放到任意有写权限的目录，例如 `D:\AutoLearn`
2. 双击 `AutoLearn.exe` → 弹出界面窗口
3. 首次使用先登录：点左栏「登录学习平台」，在弹出的学习浏览器里登录一次
   （登录态保存在 `profile/`，以后免登录）
4. 登录后左栏会自动列出账号下的课程，点一门即选中（写回 `config.json`）
5. 选好单元，点「开始」

目录里有两个 exe：

| 文件 | 用途 |
|---|---|
| `AutoLearn.exe` | 图形界面版（双击用这个，无控制台窗口） |
| `AutoLearn-cli.exe` | 命令行版（敲参数、跑 `--harvest` / `--import` 等用这个） |

### 方式二：从源码运行

```bash
npm install
npm run dev          # = node src/main.js --ui，打开图形界面
node src/main.js --ui --no-open   # 只起界面服务，不自动开窗口（调试用）
```

首次运行会自动从 `seed/` 释放默认答案库到 `data/`，并生成一份不含课程号的 `config.json`。

---

## 界面说明

**顶栏**：左边是打勾图标 + 产品名 + 版本，右边只有「新手引导」和本轮已运行时间。
运行状态看「运行过程」的当前项 / 进度条。
关掉窗口即退出程序（空闲时）；如果正在刷题，关窗口不影响后台继续，重新双击会连回来。

**左栏「操作盘」**

- **账号**：未登录时只有一个「登录学习平台」按钮；登录后自动列出账号下的课程（点一门切换），下面有「刷新课程 / 退出登录」（退出登录会清掉学习浏览器的登录状态）
- **作答模式**：只做客观题 / 主客观都做
- **单元**：按课程实际单元数显示（默认至少 1–8，多出来的自动补齐），点一下切换选中，可多选
- **提交后停留（秒）**：识别到 Reset 后再等几秒进入下一题
- **自然停留模式**：可选，视频原速播完 + 提交前随机停留
- **开始 / 终止**：运行中「开始」变灰、「终止」可用；没有时间上限，一刷到底
- **刷完自动补学时**（默认开，见「学习时长」一节）：刷题结束后自动把每个单元的学习时长补到 60 分钟

**右上半「运行过程」**

- 当前项与总数（如 3 / 29）、当前题目名、进度条
- 各单元完成情况（`U1 40/47`；有未开放项时下面标一行「3 未开放」）
- 逐项结果表：序号 / 状态 / 题目 / 正确率 / 用时（绿＝已提交或仅学习，红＝失败或需人工，灰＝其他）

**进度视图**（常驻，不可收起）

- 单元 × 小节热力图，图例含「未开放」（灰蓝）与「未开始」（浅灰）
- 标题栏只有「刷新」；登录后自动读取平台目录并出图，不需要先手动点一次

**右下半「日志」**

- 完整运行流水（与 `logs/run-日期.log` 一致），自动滚到底部，可清空显示

---

## 作答模式

**objective（只做客观题）**
选择题 / 判断题 / 填空题照常作答；凡页面上有问答文本框的页整页跳过，不填不提交。
最快最稳；被跳过的项在平台里仍是未打勾，切回 both 会重新排队。

**both（主客观都做，默认）**
问答页先查答案库，再用平台 Key 里的参考句兜底；全部问答框都有答案才提交，缺答案不提交并记入 `data/pending.json`。

两种模式都只影响问答页，客观题处理完全一致。

---

## 学习时长（补学时）

WElearn 的单元成绩大致是 **准确率 80% + 学习时长 20%**，学习时长满 **60 分钟/单元** 才拿满这一项。
而平台统计的「学习时长」= **该单元所有学习项「用时」之和**（目录里每项都显示 `用时 mm:ss`）。

所以 v2.3 起，点「开始刷题」会把两件事一起做完：

1. 把所选单元里未打勾的题刷完；
2. 刷完后自动进入**补学时阶段**：逐个打开已打勾的学习页停留，直到每个单元的学习时长都到 60 分钟。

补学时**只打开页面等时间**，不点 Submit、不改动任何作答，因此不影响成绩。
每轮停留 150 秒（`studySliceSeconds`），目标分钟数可改（`studyTargetMinutes`）；
界面「开始刷题」下面的开关可以关掉这个阶段，补到一半也可以点「终止」，已加的时长平台会记住，下次接着补。

> 实测要点：已提交的项重新打开停留，用时按真实时间 1:1 累加；同一时刻只有前台标签页在计时，
> 后台标签页会被浏览器限流，所以补学时期间**不要切走/关闭那个浏览器窗口**。

---

## 终止与续跑

- 运行中随时可点「终止」（命令行版按 `q` / `Esc` / `Ctrl+C`）：当前题放弃、不计入记录，已完成的项照常保存
- 进度记在 `data/done.json`，下次「开始」自动跳过已完成的项
- 重试上限：业务性失败（缺答案 / 有空未填 / 题型识别不了）累计 **3** 次后暂停自动重试；浏览器故障单独计数（最多 **8** 次），任何一次成功都会把计数清零
- 队列跑完会再对一次账：本批次「提交了但平台没打勾」的项当场补刷一遍（只补一次），仍不打勾的会在日志末尾列出来
- 点「清空本地记录」可全部重新排队（运行中禁用，避免删掉本轮正在用的进度）

---

## 目录结构

```
src/            源码（Node.js）
  main.js         入口：CLI 参数分发 / 启动界面服务
  ui.js           本地界面服务（127.0.0.1:17380，HTTP + SSE）
  ui-html.js      界面单文件 HTML/CSS/内联 JS
  driver.js       跑批编排：登录、读目录、队列、心跳、重试、对账
  item.js         单题作答（各题型识别与填写）
  catalog.js      平台目录读取、进度统计、done/queue 记录
  cdp.js          Chrome DevTools Protocol 客户端（带超时）
  edge.js         Edge/Chrome 启动与关闭（独立 profile）
  bank.js         答案库（问答 / 客观题）
  harvest.js      采集平台 Key 入库
  scan.js         只读扫描题型与缺答案清单
  config.js       配置与运行目录、首次运行释放答案库
  logger.js / abort.js / bus.js
tools/
  build.js        打包：seed 内联 → esbuild → Node SEA → rcedit 图标 → postject
  make-icon.js    生成 assets/icon.svg + icon.ico（Edge headless 渲染）
  self-test.js    静态 + 单元自检
  test-driver.js  假浏览器 / 假目录集成回归（写入重定向到临时目录）
  build-db.py     answers.json → answers.db（SQLite，便于查询）
  probe-*.js      平台页面结构探查脚本（开发期一次性工具）
assets/         icon.ico / icon.svg / icon-preview.png
seed/           内置默认答案库（首次运行释放到 data/）
webview/        WebView2Host.cs（曾尝试的嵌壳方案，保留备用，当前未使用）
ANSWERS.md      答案库格式说明
```

**运行期生成（不应提交到仓库）**

```
config.json      课程号 / 班级号 / 单元 / 停留秒数 / 模式等
data/            done.json、queue.json、status-rows.json、day-tally.json、
                 pending*.json、scan.json、harvest.json、answers*.json
logs/            run-*.log、screenshots/
profile/         学习浏览器的独立配置（**登录态 / Cookie 在这里**）
webview2-data/   界面窗口的独立配置
build/ dist/ release/   构建产物与 exe
```

---

## 命令行（`AutoLearn-cli.exe` / `node src/main.js`）

```
--ui --no-open            只起界面服务，不自动开窗口（调试用）
--menu                    旧版字符菜单
--units 1,2,3             指定单元直接开始
--mode objective|both     作答模式
--minutes 20              临时限制本次运行时长（默认不限，刷完为止）
--settle 5                提交成功后停留秒数
--dwell 40                视频/阅读页停留秒数
--natural                 自然停留模式（--natural-min / --natural-max）
--max-items 50            单日最多处理题数（0=不限）
--stop-at 90              所选单元进度达 90% 即停（0=不限）
--progress                只查看各单元完成情况，不作答
--login                   只打开浏览器，用于登录
--reset-done              清空本地处理记录
--harvest [--filter X]    采集问答题答案入库（只浏览不提交，不影响成绩）
--scan --units 6,7,8      只读扫描题型与缺答案清单，写 data/scan.json
--bank                    查看答案库统计
--import a.json           导入答案（JSON 数组或 CSV）
--todo                    由扫描结果重新生成待补答案清单
--help                    完整说明
```

---

## config.json 主要项

| 键 | 说明 |
|---|---|
| `courseId` / `classId` | 课程号 / 班级号（界面选课后自动写回） |
| `units` | 默认单元列表，如 `[1,2,3,4,5,6,7,8]` |
| `answerMode` | `"objective"` 或 `"both"` |
| `settleSeconds` | 提交后停留秒数（识别到 Reset 起算） |
| `dwellSeconds` | 视频 / 阅读页停留秒数 |
| `playbackRate` | 音视频倍速（默认 16） |
| `loginWaitSeconds` | 未登录时最多等多久（默认 300 秒），超时明确中止 |
| `onboarded` | 是否看过新手引导 |
| `naturalMode` / `naturalMinSec` / `naturalMaxSec` | 自然停留模式 |
| `humanize` / `answerDelayMinSec` / `answerDelayMaxSec` | 提交前节律随机停顿 |
| `browserPath` / `profileDir` | 指定浏览器 exe / 配置目录（留空自动） |
| `logKeepDays` | 日志保留天数（默认 14） |
| `sessionMinutes` / `maxItemsPerDay` / `stopAtPercent` | **已废弃**：界面不再提供，仅命令行 `--minutes` / `--max-items` / `--stop-at` 生效 |

---

## 常见问题

- **界面窗口关了但任务还在跑**：正常，重新双击 exe 会把界面重新连上（同一实例）
- **界面显示「连接断开」**：程序已退出，重新双击即可；进度已保存
- **点了开始没反应**：多半是学习浏览器未登录，点左栏「登录学习平台」登录后再试
- **学习浏览器起不来**：程序会自动清掉 `profile/` 里的锁文件后重试；仍失败请在 `config.json` 填 `browserPath`
- **某题一直不通过**：看日志里的状态与原因，多半属于下面的「能力边界」
- **端口被占用**：程序会自动换端口；若检测到已有实例，直接唤起它的界面

---

## 能力边界（程序不代做的部分）

- 纯写作 / 口语录音题：没有可判定的客观内容，不做
- 页面不暴露正确答案标记、答案库也没有的多选题：不猜
- 笔记表格类填空：个别题型的空不接受点选或输入，会记为未完成
- 缺答案的问答页：不提交，列入 `data/pending.json`，补答案后再跑

---

## 开发

```bash
npm install
npm run build              # 打包 → release/AutoLearn.exe + AutoLearn-cli.exe
node tools/make-icon.js    # 重新生成 assets/icon.svg + icon.ico
node tools/self-test.js    # 静态 + 单元自检
node tools/test-driver.js  # 集成回归（假浏览器 / 假目录，不碰真实数据）
python tools/build-db.py   # answers.json → answers.db
```

构建链路：`tools/build.js` 把 `data/` 答案库与 `assets/icon.*` 内联成 `build/seed-data.js` → esbuild 打成单文件 `build/app.cjs` → Node SEA blob → rcedit 写图标 → postject 注入 → 改 PE subsystem 分出 GUI / CLI 两个 exe。

---

## 版本变更（v2.4 摘要）

- **词库填空 / 多选词库题修复**（进度视图里「未完成 / 异常」红点的根因）：答题前 `Page.bringToFront`（后台标签页里 CDP 点击不触发页面事件，词库空点不开、选项面板不显示）；读取页面 `options.multi`，`multi=true` 时允许同一个词重复使用；选选项前校验 `currentFocus`，填完末检重填，避免焦点错位覆盖已填对的空
- 目录页打开失败自动重试自愈；登录态失效（被重定向到登录页）时中止并提示重新登录，界面新增「登录失效」状态
- 用修复后的版本重跑 7 道红点题：6 道 100 分，1 道（U7 D）83 分（首次提交时旧逻辑焦点错位，平台只记首次作答）

### v2.3

- **刷完自动补学时**：点「开始刷题」= 先刷完所选单元 → 再自动把每单元学习时长补到 60 分钟（平台口径：单元内各项「用时」之和）。补学时只打开学习页停留，不提交、不改成绩
- 新增 `src/study.js`（补学时阶段）、`tools/study-farm.js`（可单独跑）、`tools/probe-study.js`（验证「停留是否加用时」的一次性实测）
- 「开始刷题」按钮下方新增说明与开关；运行过程里补学时阶段显示「补学时」徽标与当前单元缺口
- 配置新增 `autoStudyTime` / `studyTargetMinutes` / `studySliceSeconds`

### v2.2

- 取消「本次运行时长上限」：点「开始」就一刷到底；`sessionMinutes` 不再参与运行
- 稳定性收口：出错一律复位成「已结束」不再卡「运行中」；浏览器探活改连续 3 次失败才判失联；启动不再先删 profile 锁文件；重试计数分业务失败（3）与浏览器故障（8）且成功即清零；队列跑完自动对账补刷；日志与记录改用本地时区；`done.json` / `queue.json` 原子写；运行中禁用「清空本地记录」
- 未登录不再硬跑：最多等 5 分钟（`loginWaitSeconds`）后明确中止
- 打勾表格题（`<et-choice multiple tick>`，如 U3 H. Watch for Humor）现在能自动作答
- 统计不再「假装全做完」：分母包含未开放项（30/33），单独标「3 未开放」；未开放 / 未开始色差加大
- 界面：新手引导三步；删掉「单日题量上限 / 进度阈值」与大段说明；左栏改账号区（登录 / 课程列表 / 退出登录）；底部四行菜单去掉；进度视图常驻且登录后自动加载，只留「刷新」；下划线文字按钮改无下划线样式；顶栏删掉「就绪」与 ×；关窗口空闲即退出
- 图标：窗口标题栏 / 任务栏统一为内页同款「深灰圆角底 + 白对勾」

完整历史（v1.0 → v2.4）见 `README.txt`。
