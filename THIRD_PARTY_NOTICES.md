# Third-Party Notices

本项目在设计过程中参考了以下开源资产。本声明用于履行其许可证的署名与许可声明义务。

---

## zenstory-ai/oh-story-claudecode

- 项目地址：https://github.com/zenstory-ai/oh-story-claudecode
- 许可证：MIT License
- 版权声明：Copyright (c) 2025-2026 oh-story-claudecode

### 复用范围

本项目参考并复用了该项目的**规则设计思路与去 AI 味对照语料**，具体包括：

1. `story-deslop` 的三层诊断框架（表达层 / 用笔层 / 故事层）与分级策略（`review_required` / `advisory`）；
2. 29 类 AI 腔信号类别的命名与判定语义（如 `not-is-comparison`、`negation-parade`、`voice-contrast`、`trailer-ending`、`cliche-density-tic` 等）；
3. `demo/去AI味对照/` 中公开的人工构造 AI 腔样例、真实正文样例与逐句对照语料，作为本项目确定性扫描器的测试用例来源；
4. `banned-words.md` 中"词表仅作线索、不逐词照删"的规则设计原则。

上述内容在本项目中以 **Python 重新实现**，未复制该项目的 Node.js 脚本源码；规则与语料按 MIT 协议使用。

### MIT License（原文）

```
MIT License

Copyright (c) 2025-2026 oh-story-claudecode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 净室重写资产（未复用源码）

以下两个项目仅参考其**公开文档/ README 中描述的设计思路**，未读取、复制或移植任何源码，因此不产生源码层面的许可义务：

- `zy-zmc/tianming-novel-ai-writer`：参考 15 维事实快照、12 类变更声明、6 道门禁与状态回写闭环的设计思想（仓库无 LICENSE 文件，且 README 附加商用授权要求）。
- `heider-x/vela`：参考按段落/句号分块与章节范围过滤等检索设计思想（GPL-3.0，避免源码复用）。
