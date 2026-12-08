# 答案库说明（answers.json / answers.db）

问答题（长句作答）用的题目-答案对照库。程序作答时按「答案库 → 平台模型答案」的顺序取答案。

## 一、文件位置

| 文件 | 作用 | 谁维护 |
|---|---|---|
| `datanswers.json` | 运行时答案库，程序只读这一个 | 程序自动写入 + 你手工编辑 |
| `answers.db`（根目录） | 同内容的 SQLite 版本，便于用数据库工具查询 | 由 `tools/build-db.py` 从 json 生成 |
| `data/pending.json` | 采集到的「缺答案」题目清单 | 程序写入，你补充后导入 |
| `data/harvest.json` | 每页采集明细（含平台原始 model key） | 程序写入，只作参考 |

## 二、字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `prompt` | string | 题干原文，用于相似度匹配。可留空，留空时按位置兜底 |
| `answer` | string | 提交进文本框的答案。多句用句号分隔，程序原样写入 |
| `unit` | number | 单元号 1–8 |
| `section` | string | 小节名，如 `A. Communicate`，与目录里的题名一致 |
| `idx` | number | 该页第几个文本框（从 1 开始） |
| `modelKey` | string | 平台自带的 model key 原文，仅供追溯 |
| `origin` | string | `manual`（人工/导入，优先级最高）、`harvest`（采集）、`import` |
| `source` | string | 来源标记，如 `welearn-key`、`manual` |
| `at` | string | 写入时间 |

## 三、匹配顺序

1. **题干完全一致**（规范化后：小写、去标点、压空格）
2. **同单元内题干相似**（词集 Jaccard ≥ 0.72）
3. **位置兜底**：同 `unit` + `section` + `idx`

`origin=manual` 的条目不会被后续采集覆盖；同一题再次采集时只更新 `harvest` 条目。

## 四、怎么补答案

### 方式 1：直接改 json
在 `datanswers.json` 的 `entries` 数组里加一条：

```json
{ "prompt": "What is one positive social movement that you would like to see happen in the future?",
  "answer": "I would like to see a movement that makes public libraries and free online courses available to everyone, because equal access to knowledge is the first step toward equal opportunity.",
  "unit": 2, "section": "A. Communicate", "idx": 3,
  "origin": "manual", "source": "manual" }
```

### 方式 2：批量导入 CSV
表头固定为 `unit,section,idx,prompt,answer`，之后：

```
AutoLearn.exe --import my-answers.csv
```

### 方式 3：界面里看缺口
`AutoLearn.exe --bank` 看总数与分布；`data/pending.json` 列出所有「只有 Answers will vary.」没有示例的题，照着补即可。

## 五、生成 SQLite

```
python tools/build-db.py
```

输出 `answers.db`，表 `answers`，字段同上，另加 `prompt_norm` 便于模糊查询：

```sql
SELECT unit, section, idx, substr(answer,1,60) FROM answers WHERE unit = 2 ORDER BY section, idx;
SELECT * FROM answers WHERE prompt_norm LIKE '%social movement%';
```

## 六、答案从哪来

1. **平台自带 model key**：点题目页的 `Key` 按钮后，每个文本框旁会出现 `.key`，多为
   `Answers will vary. (e.g. …)`。程序取括号里的示例作为答案（`deriveAnswer`）。
2. **人工补充**：只有 `Answers will vary.` 没有示例的题，答案不唯一，由你写一句放进去。
3. **外部答案书**：如已购教材配套答案，转成上面的 CSV 导入即可。

> 说明：`zixiaoliao.com` 那类站点只提供扫描图预览，且仅前几页免费，无法作为程序的数据源；
> 且答案以图片形式给出，无法可靠转成文本。这里走的是「平台 model key + 人工补缺」的路线。
