# 词条字段名称

字段 ID 与语义由统一模型定义；中英文名称只在 `src/lexical/field-catalog.ts` 维护。词典详情、词库阅读、字段管理、编辑器及 AI 草稿审阅复用此目录；`dictText` 的旧展示键只作为目录入口，不再维护另一份字段名称。

| 字段 | English | 中文 |
| --- | --- | --- |
| `language` | Entry language | 词条语言 |
| `translationLanguage` | Translation language | 译义语言 |
| `itemType` | Entry type | 词条类型 |
| `phonetics` | Pronunciation | 音标 |
| `cefr` | CEFR level | CEFR 等级 |
| `examTags` | Exam tags | 考试标签 |
| `topic` | Topic | 话题 |
| `meanings` | Meanings | 释义 |
| `examples` | Examples | 例句 |
| `forms` | Word forms | 词形变化 |
| `derivedWords` | Word family | 词族 |
| `phrases` | Phrases and collocations | 短语与搭配 |
| `relations` | Related words | 关联词 |
| `tip` | Usage tip | 用法提示 |
| `usageNote` | Usage notes | 用法说明 |
| `frequency` | Frequency | 词频 |
| `sources` | Sources | 内容来源 |

## 用法字段边界

- `tip`：简短、实用的用法提示。标题为 Usage tip／用法提示。
- `usageNote`：解释性说明、辨析、易错点、地区用法或语域差异。标题为 Usage notes／用法说明。
- 两者独立保存、独立设置可见性、独立渲染标题；空内容不显示，两者都有时均展示，不复制到另一个字段。
- MDX 明确标为 `.tip` 的内容对应 `tip`，其他说明对应 `usageNote`；同类多段说明保留，不后写覆盖前写。JSONL 使用其 `usage_tip` 与 `synonym_note` 的明确来源结构。
- AI 生成遵循同一字段含义；数据键保持不变，不需要迁移已有词库或重置用户记录。

## 分组与字段

Usage／用法、Word family and relations／词族与关联、Classification and frequency／分类与词频是多个字段的导航分组，不作为单个字段的别名。仅含一个字段的导航分区直接使用该字段名称。CEFR level 是字段名，估计状态是独立属性，不能把整个字段命名为 CEFR estimate。
