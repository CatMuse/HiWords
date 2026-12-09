# HiWords 统一词库实际交付与验收

日期：2026-12-02。范围：T01—T10。代码、构建及词库已落地；未提交 Git、未发布版本。原工作区已有的其他改动保持不动。

## 逐项结果

| 任务 | 实际交付 | 验收证据／边界 |
| --- | --- | --- |
| T01 字段核对 | `lexical-fields.md` 字段表、生产元数据取舍、代表样例、源文件校验值 | 发布版 v1.0.0 JSONL、wordlists、Anki ZIP 已用发布 SHA-256 验证；保留 CC BY-SA 4.0、NOTICE |
| T02 数据模型 | v3 可选扩展：词典身份、用途、语法／义项音标、音节重音、考试标签、个人阅读记录、字段策略 | 往返及结构测试；未自动改写已有文件，无破坏性版本迁移 |
| T03 MDX 转换 | 共用 `openLearnerEntry`；全部可解析义项／例句；同一 MDX 记录多个 section 分候选，保留各自上游身份 | 原版 MDX 全量审计：221,677 键，222,955 候选解析；178,780 完整结构、44,175 词形候选，未知／无效均 0。统计包含查询键别名，不等于独立词条数；见 `mdx-conversion-coverage.json` |
| T04 编辑器 | 原有编辑器编辑新字段、个人记录；统一字段目录、显示／AI 设置；用户修改义项、读音、例句后清除其原来源引用 | Obsidian 逐个打开 record/data/appeal/software，修改笔记、保存重读，学习字段完整不变；临时样本已回收 |
| T05 写入与收藏 | 同目录 `.favorites.hiwords`、身份去重、共享路径写锁、编辑器草稿事务、失败回滚、重名校验、文件注册 | 并发、失败、重命名、重复编辑窗口、设置失败恢复有测试；实际重载成功。整目录移动更新关联路径；单独把收藏移出 MDX 目录后仍是普通词库，新收藏按当前 MDX 同目录落盘 |
| T06 收藏与高亮 | 摘要／详情星标；原词及无歧义 forms；收藏优先；取消含个人记录时确认；外部修改防抖刷新、删除移除索引 | 实机 format→formats、取消确认／取消操作、多库重叠／删除收藏后仍从另一库读取均通过；axes 歧义由自动化测试覆盖 |
| T07 个人记录 | Details/Note/Sentence/Context；保存才收藏；note 与 readingRecords；来源链接 | 实机 Markdown 原文跳回、PDF `#page=1` 路由、Web URL 保存及点击参数通过。Web 采用拦截 window.open 验证，未真实打开网站；未宣称 PDF/Web 原生选区全流程均已人工验收 |
| T08 分级词库 | 13 份独立简体 `.hiwords`、Anki 成员提取和转换脚本、报告及许可 | 成员依 v1.0.0 Anki 牌组，全部匹配；每份完整结构校验，落盘与生成文件逐字节一致；未自动启用全部高亮 |
| T09 AI | 统一字段约束、默认补空、逐字段审阅、过期冲突保护、AI 来源与估计等级标记 | 模拟响应测试；实机注入模拟草稿→审阅→应用→保存，保留笔记／阅读记录。没有调用真实 AI 或产生 API 费用 |
| T10 回归交付 | 中英文 README、词典说明、字段文档、样例、审计脚本及报告、生产构建 | 177/177 测试通过，0 skipped；`npm run build` 通过；实机最新构建重新加载成功且无捕获错误；`git diff --check` 通过 |

## 数据位置与数量

收藏：`Dictionaries/open-learner-dict/open-learner-dict.favorites.hiwords`。
分级词库：`Dictionaries/open-learner-dict/levels/`，总计 237,692,013 字节，约 226.68 MiB（格式化 JSON，词库之间有内容重复）。

| 文件 | 卡片数 | 原始成员重复数 |
| --- | ---: | ---: |
| top10000 | 9,997 | 3 |
| top3000 | 3,000 | 0 |
| cefr-a1 | 845 | 0 |
| cefr-a2 | 1,223 | 0 |
| cefr-b1 | 2,359 | 1 |
| cefr-b2 | 4,540 | 4 |
| cefr-c1 | 6,490 | 4 |
| cet4 | 3,833 | 1 |
| cet6 | 5,370 | 0 |
| gk | 3,632 | 0 |
| ky | 4,785 | 0 |
| phrases-a1-b2 | 5,643 | 0 |
| zk | 1,588 | 0 |

所有组 missing=0；同一牌组重复成员去重，不把不同 CEFR 组擅自累计。C2 没有匹配的 Anki 牌组，本次不交付推测的 C2。完整字段缺省数、字节数见 `open-learner-conversion-report.json`。

## 可重复验证

```sh
python3 scripts/extract-anki-members.py /path/to/extracted-release
node scripts/build-open-learner-packs.mjs --source /path/to/extracted-release --output /new/output --sample
node scripts/build-open-learner-packs.mjs --source /path/to/extracted-release --output /another/new/output
node scripts/audit-mdx-lexical.mjs /path/to/dictionary.mdx /new/mdx-report.json
HIWORDS_MDX_SAMPLE=/path/to/open-learner-dict.mdx npm test
npm run build
git diff --check
```

生成器拒绝覆盖已有输出目录；审计报告拒绝覆盖已有文件。构建会生成插件根目录 `main.js`，不提交生成产物。

## 明确边界

- “字段一致”指同一结构及语义，不等于从 HTML 恢复未导出的原始值。MDX 不含源 sense_id、rank、stress、level_estimated 时留空，JSONL 分级库可保留原值。
- 结构化收藏针对 Open Learner 布局；其他 MDX 保留原始详情及原收词入口。
- 同名／多候选记录分别选择和收藏；不自动把 core、gloss、phrase、inflection 等不同上游身份合并成一份词条。
- 字段显示策略作用于 `.hiwords` 阅读视图；编辑能力及原始 MDX 详情不受此策略裁剪。
- Web 返回原网址；没有滚动位置恢复。Markdown 定位首个完全匹配原句；没有匹配时打开文件。PDF 有可用页码时保存页码；未保证句级坐标定位。移动端未实机验收。
- 收藏在 MDX 的当前目录按词典身份复用；同一目录多个关联收藏拒绝模糊选择。单独移动收藏文件保留其普通词库能力，但不跨整个知识库偷偷搜寻再写入。
- Obsidian 开发环境的 hot-reload 与手动重载一度竞争，产生重复 view 注册。已临时卸载本次会话 hot-reload、清掉孤立注册、正常重新加载 HiWords；未改用户持久插件启用列表，最终重载通过；检查结束已恢复 hot-reload 本次会话。
- QA 临时文件已移入 Obsidian 回收站，测试记录已移除；用户收藏 convey/hard/become 等保留。没有重置用户学习状态或主题。
