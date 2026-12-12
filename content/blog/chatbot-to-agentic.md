---
title: "Chat-bot到Agentic再到未来：经典的扩容难题"
date: 2026-03-15
tags: [AI, Agent]
author: "杨翌"
aliases: ["blog/Chat-bot到Agentic再到未来-经典的扩容难题"]
---

# Context is All You Need?

---

最近在 AI 这个方向又看了点东西，在这里简单做一点文献总结吧。

从我本科毕业那年到现在，再次回到这个领域，有种沧海桑田的感觉。但回头梳理一路的演变还是有迹可循的。已知Transformer构建出来的大模型路线能够仅通过token级别的推理完成各种复杂任务，那么简单回顾下来，AI架构这几年的进化在表面上是模型和算力的提升，实质深层则始终是对“如何装下更多上下文、如何更高效利用信息和模型注意力”的探索。

## 一、Chat-bot：一次性的世界

当2022年 ChatGPT 这个产品出世，是以Chat-bot作为最初形态的：一次前向传播，从输入到输出结束token，中间没有任何额外的"思考"和多步骤探索。

形式化地说，给定输入序列 $ x = (x_1, x_2, ..., x_n) $，模型通过自回归方式生成输出：

$$
p(y|x) = \prod_{t=1}^{T} p(y_t | y_{<t}, x)
$$

整个过程是**一次性的**：输入进去，输出出来，结束。

但就是这样"一次性"的简单方式，凭借海量数据、精心标注和巧妙的训练设计，却达到了惊人的效果：只要在提示词中塞进足够的信息，模型就能完成相当复杂的任务——写代码、分析问题、做决策。于是，**上下文**成了关键：你能塞进去多少信息，决定了模型能解决多复杂的问题。

---

## 二、上下文的天花板

最直接的思路是扩大模型的上下文窗口。但这里有硬限制。

### 2.1 O(n²) 

Transformer的核心是自注意力机制（Self-Attention）[1]。对于长度为 $ n $ 的序列，注意力计算需要：

$$
\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V
$$

其中 $ Q, K \in \mathbb{R}^{n \times d_k} $，矩阵乘法 $ QK^T $ 的复杂度是 **O(n²)**。这意味着：
- 上下文长度翻倍，计算量翻4倍
- 内存消耗同样是O(n²)，因为要存储 $ n \times n $ 的注意力矩阵

推理时为了避免重复计算，需要缓存每一层的Key和Value向量：

$$
\text{KV Cache Size} = 2 \times L \times n \times d \times \text{sizeof(dtype)}
$$

其中 $ L $ 是层数，$ n $ 是序列长度，$ d $ 是隐藏维度。以GPT-4级别的模型为例，128K上下文的KV Cache就需要数十GB显存。

### 2.3 扩展技术的演进

为了突破这个限制，研究者们发明了一系列技术：

| 技术 | 核心思想 | 效果 |
|------|----------|------|
| RoPE | 旋转位置编码，支持长度外推 | 训练短序列，推理长序列 |
| Flash Attention | 优化GPU显存访问模式 | 减少IO，加速计算 |

上下文窗口从最初的2K（GPT-2）扩展到了128K（GPT-4 Turbo）甚至1M（Gemini 1.5）。1M tokens约等于75万英文单词或100万汉字——相当于一次性塞进去整本《红楼梦》还有余。

但问题在于：**增长速度赶不上需求爆发的速度，且边际效应在递减**。例如斯坦福2023年的研究"Lost in the Middle"[2]发现：

> 即使是专门训练处理长上下文的模型，也难以有效利用上下文中部的信息。模型对开头和结尾的信息利用效率高，中间部分像是"丢了"。

尽管新一代模型有所改善，但问题并未完全解决。2024年的[BABILong基准测试](https://arxiv.org/abs/2406.10149)显示，主流LLM仅能有效利用10-20%的上下文，且随着推理复杂度增加，性能急剧下降。

---

## 三、Agentic：为什么说是"扩容"？

人们常说Agentic是对Chat-bot的一次扩容。但这里有个反直觉的点。实际上，Agentic对上下文的消耗反而是更快的，而且对推理服务的压力也是更大的，那么哪里来的“扩容”呢？

### 3.1 复杂度爆炸

Chat-bot的多轮对话，上下文消耗是线性的：

$$
\text{Context}_{chatbot} = O(k \cdot \bar{l})
$$

其中 $ k $ 是对话轮次，$ \bar{l} $ 是平均每轮长度。

但Agentic模式完全不同。其基础是ReAct框架[3]提出的循环：

```
while not done:
    thought = model.reason(context)      # 思考
    action = model.decide(thought)       # 决策
    observation = env.execute(action)    # 执行并观察
    context += [thought, action, observation]  # 累积上下文
```

这个 **Thought → Action → Observation** 循环的问题在于：
1. 每一轮都要把**完整的交互历史**塞进上下文
2. 循环次数 $ T $ 由模型自己决定，不受人类控制
3. 每轮观察结果（如工具调用返回）可能很长

最坏情况下，上下文增长是 **O(T²)** 级别——假设每轮新增内容包含之前所有轮次的摘要引用。

### 3.2 实践中的压力

Manus的CTO在 [访谈](https://www.youtube.com/watch?v=UqMtkgQe-kI&t=16s) 中提到：产品刚上线时，模型服务商根本承载不了这么大的调用量。一个复杂任务可能触发数十次甚至上百次模型调用，每次都带着越来越长的上下文。

这也解释了为什么Anthropic和OpenAI都在疯狂优化推理成本——一个Agentic任务可能触发数十次模型调用，每次都携带累积的上下文，token消耗远超单轮Chat。

---

## 四、强化学习视角：探索一个更大的世界

换个角度看这个问题。

### 4.1 MDP框架

强化学习把智能体和世界的关系形式化为马尔可夫决策过程（MDP）：

$$
\mathcal{M} = (S, A, P, R, \gamma)
$$

- $ S $：状态空间（世界的所有可能状态）
- $ A $：动作空间（智能体能做的所有动作）
- $ P(s'|s,a) $：状态转移概率
- $ R(s,a) $：奖励函数
- $ \gamma $：折扣因子

智能体的目标是学习一个策略 $ \pi(a|s) $，最大化累积奖励：

$$
J(\pi) = \mathbb{E}_{\tau \sim \pi}\left[\sum_{t=0}^{\infty} \gamma^t R(s_t, a_t)\right]
$$

### 4.2 两种范式的本质区别

从这个视角看：

**Chat-bot** 试图把整个状态空间 $ S $ 一次性编码进上下文。相当于：
- 把所有规则、所有背景、所有可能的情况，都塞进 prompt
- 然后期望模型一次性给出最优动作

但上下文窗口 $ n $ 是硬上限，能表达的状态空间复杂度有限：

$$
|S_{expressible}| \leq O(V^n)
$$

其中 $ V $ 是词表大小。实际上远达不到这个上界，因为自然语言的信息密度有限。

**Agentic** 更像policy learning：
- 智能体从当前状态 $ s_t $ 出发
- 根据策略 $ \pi(a|s_t) $ 选择动作
- 观察环境反馈 $ s_{t+1} $
- 迭代优化

收集到的信息是**按需获取**的，而不是大而泛的"所有规则"。这本质上是用**时间换空间**——通过多步交互，间接访问更大的状态空间。

---

## 五、压缩：信息密度的权衡

现在所有的Agent框架都支持上下文压缩——对旧的历史内容做摘要提炼。

### 5.1 信息论视角

从信息论角度，压缩的本质是在离散空间（自然语言）里提高信息密度。设原始上下文的信息熵为 $ H(X) $，压缩后为 $ H(X') $：

$$
H(X') < H(X)
$$

压缩必然丢失信息（除非原文本身有冗余）。问题是：丢的是噪音还是关键细节？

### 5.2 渐进式摘要

典型的压缩策略是**渐进式摘要**：

```
if len(context) > threshold:
    old_context = context[:split_point]
    summary = model.summarize(old_context)
    context = summary + context[split_point:]
```

MemGPT[8]把这个思想发挥到极致，模拟操作系统的内存层次：
- **主上下文**：相当于内存，容量有限但访问快
- **外部存储**：相当于磁盘，容量大但需要显式读取
- 模型自主决定何时"换入换出"信息

### 5.3 压缩的代价

压缩次数越多，信息失真越严重。假设每次压缩保留信息比例为 $ \alpha < 1 $，经过 $ k $ 次压缩后：

$$
\text{Information Retained} = \alpha^k \cdot H(X_0)
$$

当 $ k $ 足够大时，原始信息几乎完全丢失。这解释了为什么Agent在处理超长任务时会"遗忘"早期的关键细节。

---

## 六、还不够：有限游戏的困境

需求永远在上涨。目前的代码Agent在大规模代码库的重构上依然力不从心。

### 6.1 上下文管理的困境

随着Agent执行任务，交互历史不断累积，上下文长度持续增长。研究表明（[ACON, 2024](https://arxiv.org/abs/2510.00615)），这会导致：
- **上下文中毒**：错误信息一旦进入上下文，会被模型视为事实
- **情境干扰**：过长上下文稀释注意力资源，模型开始忽略原有知识
- **语境混淆**：冗余内容干扰决策，准确率显著下降

此外，当前Agent训练的效率也受限于RL信号本身。Karpathy在2025年的访谈中形容RL是"通过一根吸管吸取监督信号"[4]——信号稀疏、嘈杂，成功路径中的每一步都被视为正面经验，即使其中包含弯路或错误。这解释了为什么Agent训练需要海量资源，却仍然难以稳定收敛。

### 6.2 又笨又懒的实习生：看不完、记不住

另一个常见失败模式源于**探索策略的不完美**：

当前Agentic模型学到的探索policy并不会主动阅读完整个代码库——它倾向于"够用就停"，只看与当前任务直接相关的部分。这导致Agent对全局缺乏认知，可能实现一个早已存在的模块。

即使Agent真的读完了整个代码库，还会遇到压缩问题：由于上下文限制，早期内容被摘要压缩，关键细节在压缩中丢失，最终导致重复实现。

这不是模型能力问题，而是系统设计问题——广义上讲，还是上下文不够。

实际上在有限规模的软件开发中，已经可以绝对信任 AI 了，为什么还是无法真正实现自动化开发呢？我认为的原因是，目前还是没有一个 “可拓展的” 扩容路线，让模型能够真正了解所有的上下文。当然现在 cursor 的 plan mode 之类的已经很大程度上解决这个问题了，但好像还是不太够？

---

## 七、两条扩容路径

如何进一步扩容？

### 路径一：横向，Multi-Agent

单个智能体只能探索决策树的一个分支，认知受限于自身的上下文窗口 $ n $。

多智能体系统的思路是：让 $ k $ 个Agent各自探索不同分支，然后汇总信息。系统的有效认知容量变成：

$$
\text{Cognitive Capacity} = O(k \cdot n)
$$

代表性工作包括：
- **MetaGPT**[5]：多Agent协作的软件开发框架，不同Agent扮演产品经理、架构师、程序员等角色
- **AutoGen**（Microsoft）：灵活的多Agent对话框架
- **Generative Agents**[6]：斯坦福的虚拟小镇实验，35个AI Agent自主产生社交行为、计划派对、建立关系

多智能体的优势：
1. **任务并行**：不同Agent同时处理不同子任务
2. **视角多样性**：每个Agent看到"世界"的不同侧面
3. **容错性**：单个Agent的错误可以被其他Agent纠正

但也有代价：Agent间通信本身消耗上下文，协调开销可能抵消收益。如果单纯为了并行的话，目前的 subagent 方案其实就足够了，但如果为了增加可靠性和准确性，重要的还是要实现容错。最早的尝试可能是用在预测市场的基于AI的预言机，目前我在的小项目有这方面的工作，可以期待一下（

### 路径二：纵向，多层缓存

另一个思路是把智能系统类比为计算机的存储层次结构：

```
┌─────────────────────────────────────┐
│  L1: 主上下文 (Context Window)       │  ← 容量小，访问快
├─────────────────────────────────────┤
│  L2: 工作记忆 (Summarized History)   │  ← 压缩后的近期历史
├─────────────────────────────────────┤
│  L3: 外部存储 (RAG / Vector DB)      │  ← 容量大，需要检索
├─────────────────────────────────────┤
│  L4: 文件系统 (grep / read_file)     │  ← 无限容量，需要工具调用
└─────────────────────────────────────┘
```

代表性技术：
- **RAG**[7]：检索增强生成，从外部知识库检索相关内容注入上下文
- **MemGPT**[8]：模拟OS内存管理，自主决定信息的换入换出
- **MCP协议**：Anthropic提出的工具/上下文标准化协议
- **文件系统工具**：直接提供grep、read_file等工具，让模型自己找信息

### 核心挑战：自动记忆管理

但目前所有方案都无法完美解决一个问题：**如何不需要人工维护，"自动地"管理记忆？**

人类的记忆系统具有以下特性：
1. **自动遗忘**：不重要的信息自然消退
2. **关联提取**：相关记忆被当前情境自动激活
3. **经验沉淀**：重复经历会固化为"直觉"

目前的Agent系统距离这个目标还很远。更像是一个不太聪明但勤奋的实习生——记性不好，但好记性不如烂笔头，自己整理了一堆笔记，沉淀了不少经验。关键时刻翻翻笔记，遇到类似问题就能在之前经验的基础上快速启动。

Google在2025年提出的"Reasoning Memory"框架[9]，也许是朝这个方向的探索？让Agent从自身经验和错误中积累知识，实现真正的自我进化？

多说一句，最近 Anthropic 搞的 Skills 协议，其实是一个非常完善的类似 agent-oriented Notion Book 的文件架构。虽然有提到过可以通过AI来生成skill，但生成质量还是不高的，且还是要人工来写效果才最好。Anthropic 的计划也许是这样，把这个协议开源出来，这样全世界的优秀程序员贡献优秀好用的 skills，然后 Anthropic 拿来当作高质量数据训练主动上下文卸载的 agent，谁知道呢。

---

## 总结

从Chat-bot到Agentic的演进，本质上是一场关于 **上下文** 扩容：

1. **Chat-bot** 试图把整个世界一次性塞进上下文，但上下文窗口有硬上限
2. **扩展上下文** 遇到O(n²)复杂度、KV Cache内存、边际效应递减等问题
3. **Agentic模式** 用时间换空间，通过多步交互访问更大的世界，但带来复杂度爆炸
4. **压缩** 提高信息密度，但必然丢失信息
5. **Multi-Agent** 和 **多层缓存** 是进一步扩容的两条路径

最终的问题也许归结为：如何让AI像人一样，自动管理自己的记忆？

---

## 参考文献

1. Vaswani et al., [Attention Is All You Need](https://arxiv.org/abs/1706.03762), NeurIPS 2017
2. Liu et al., [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172), Stanford 2023
3. Yao et al., [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629), ICLR 2023
4. Karpathy, [RL信号效率问题访谈："通过吸管吸取监督信号"](https://www.fisherdaddy.com/posts/andrej-karpathy-decade-of-agents-ai-reality-check/), 2025
5. Hong et al., [MetaGPT: Meta Programming for Multi-Agent Collaborative Framework](https://arxiv.org/abs/2308.00352), 2023
6. Park et al., [Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442), Stanford 2023
7. Lewis et al., [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401), NeurIPS 2020
8. Packer et al., [MemGPT: Towards LLMs as Operating Systems](https://arxiv.org/abs/2310.08560), UC Berkeley 2023
9. Google, [Reasoning Memory Framework](https://aigc.izzi.cn/article/28832.html), 2025
