---
title: "真正的预测市场宝典（一）：规则套利策略"
date: 2026-09-01
tags: [预测市场, AI, 交易]
cover: "../assets/covers/真正的预测市场宝典一-规则套利策略.jpg"
author: "杨翌"
aliases: ["blog/真正的预测市场宝典一-规则套利策略"]
---

![](../assets/covers/真正的预测市场宝典一-规则套利策略.jpg)

	


虽然曾经做过相关开发，我本人对于纯粹的金融其实不感兴趣，但我目前对llm和agent感兴趣，而预测市场交易可以、也必须通过 llm 的能力才能够真正实现价值提取。

llm 不是智能本身，而是人类智能的执行器。教会 llm agent 研究的能力，是让 llm 高效地自举迭代进化的重要一步。

另一方面，预测市场交易表面上是考验 agent 的预测能力，实际上是在让模型在这个小领域进行充分的定量研究，这个过程充分考验了广义科研活动中的理解、总结、建模、实践的能力以及其固有的世界知识深度。当前 AI 4 Science、自进化的主题越来越活跃，预测市场这个任务必然是这个方向早期的重要一步。

话说回来，这个系列是面向投机、套利者的经验分享。第一节先从老生常谈的规则套利开始。由于套利本身对速度又很高要求，一般是不使用 Agent 的，完全根据预测市场的规则、利用脚本代码来自动发现机会和套利。

---

## 预测市场规则

预测市场把未来事件转化为可以交易的结果合约。一个事件只有“发生”与“不发生”两种结果时，称为二元事件；即使事件存在多个结果，也可以把每个结果分别看成一个 Yes/No 市场。在每个市场中，交易者既可以抵押 1 美元，同时铸造一枚 Yes 代币和一枚 No 代币，也可以直接在市场上买入其中一枚。市场满足结算条件后，平台根据预先规定的真实结果进行裁决，只有代表最终结果的代币能够兑换 1 USDC，另一枚代币归零。



### 概率与公允价格

为什么市场价格通常可以理解为概率？因为一枚 Yes 代币本质上是一张二元期权：到期事件发生时支付 1 美元，否则支付 0。按照无套利定价，其价格等于未来支付的折现期望：

```text
V₀ = e^(−rT) × q
```

其中，`r` 是资金利率，`T` 是距离结算的时间，`q` 是风险中性概率。当利率和资金占用影响较小时，`e^(−rT) ≈ 1`，于是价格 `V₀` 就近似等于事件发生概率 `q`。因此，一个价格为 0.65 美元的 Yes 合约，通常被解读为约 65% 的隐含概率。



## 二元市场完整集套利

同一市场，二元合约的 Yes 与 No 最终只有一个赢家，理论上每一对的合计回报是 1。

- 如果市场上 Yes 和 No 最佳买入的价格只和小于1，则形成“买入套利机会”，yes/no 分别购买一个，即可锁定 （1 - Yes 和 No 最佳买入的价格之和）的利润
- 如果市场上 Yes 和 No 最佳卖出的价格只和大于1，则形成“卖出套利机会”。使用1 美元铸造yes/no各一个，然后直接卖掉即可锁定（Yes 和 No 最佳买入的价格之和 - 1）。



## 组合市场

事物之间存在普遍的联系。这是基本的哲学原理。而在金融市场上，联系赋予了不同资产之间的套利机会。

事件本身的发生概率是一个随机变量，多个市场的事件如果存在逻辑依赖，那么对应的随机变量就可以表达为一个概率等式或者不等式。而这个等式/不等式关系和真实的价格对比，就可以指导我们找到套利机会。

真正 ai-native 的关联市场策略后面会讲，这里我们确定一个逻辑关联的市场间存在套利关系时，会要求其在所有情况下都满足一个恒等式或者不等式。




相等的情况比如：https://polymarket.com/event/ny-16-democratic-primary-winner

一场竞选有多个候选人，我们设：

- A：[NO — Jamaal Bowman wins](https://polymarket.com/event/ny-16-democratic-primary-winner/will-jamaal-bowman-win-the-ny-16-democratic-house-primary)
- B：[YES — George Latimer wins](https://polymarket.com/event/ny-16-democratic-primary-winner/will-george-latimer-win-the-ny-16-democratic-house-primary)
- C：[YES — Other wins / primary not held](https://polymarket.com/event/ny-16-democratic-primary-winner/will-another-candidate-win-the-ny-16-democratic-house-primary)

|结果|A：NO Bowman|B：YES Latimer|C：YES Other|B+C|
|---|---|---|---|---|
|Bowman 获胜|0|0|0|0|
|Latimer 获胜|1|1|0|1|
|其他人获胜或初选未举行|1|0|1|1|

因此每个世界都满足：

```
NO_Bowman = YES_Latimer + YES_Other
```

PS：特殊的，如果使用api查询这个市场，可以发现它还是一个 NegRisk 市场，这表示这个市场只能有一个结果。假设你有一个 No_bowman，可以换成Yes_latimer和Yes_Other。 

如果实际上价格偏离了上面的等式即：

```
price(A) > price(B) + price(C)
```

例如，如果 `NO_Bowman` 价格为 0.95 一枚，`YES_Latimer` 为 0.60 一枚，`YES_Other` 为 0.30 一枚，则：

```text
0.95 > 0.60 + 0.30
```

由于 `A` 是 `NO_Bowman`，它的互补代币就是 `YES_Bowman`。在只能买入、不能直接卖出的情况下，买入：

```text
YES_Bowman + YES_Latimer + YES_Other
```

三个结果互斥且穷尽，所以无论最终谁获胜，总有且只有一枚代币支付 1 USDC：

```text
Bowman 获胜：1 + 0 + 0 = 1
Latimer 获胜：0 + 1 + 0 = 1
Other 获胜：0 + 0 + 1 = 1
```

假设没有手续费和滑点，组合成本为：

```text
(1 - 0.95) + 0.60 + 0.30 = 0.95
```

最终固定收到 1 USDC，套利利润为 0.05 USDC。实际交易中应使用三条腿各自可成交的 `ask`，并检查：

```text
ask(YES_Bowman) + ask(YES_Latimer) + ask(YES_Other) + fees < 1
```

另外，假如：`NO_Bowman=0.9`、`YES_Latimer=0.8`、`YES_Other=0.2`，实际上满足的是：

```text
0.9 < 0.8 + 0.2
```

这代表 `NO_Bowman` 被低估。买入式做法变为：

```text
NO_Bowman + NO_Latimer + NO_Other
```

在三个最终世界中的支付分别是：

```text
Bowman 获胜：0 + 1 + 1 = 2
Latimer 获胜：1 + 0 + 1 = 2
Other 获胜：1 + 1 + 0 = 2
```

如果互补代币的买入价格分别为 `NO_Bowman=0.9`、`NO_Latimer=0.2`、`NO_Other=0.8`，总成本为 1.9，固定收益为 2，利润为 0.1。对应的买入条件是：

```text
ask(NO_Bowman) + ask(NO_Latimer) + ask(NO_Other) + fees < 2
```

如果平台允许 NegRisk 的原子转换并且你可以卖出，低估方向也可以直接买入 `NO_Bowman`，转换为 `YES_Latimer + YES_Other` 后卖出；但在只能买入的限制下，上面的互补 token 组合已经可以把收益锁定。

### 不相等但严格支配的情况

不相等关系的典型形式是：如果事件 A 发生，事件 B 必然发生，但 B 还覆盖更多情况，则：

```text
A ⇒ B
payoff(A) ≤ payoff(B)
```

真实的跨 event 例子是 Polymarket 的两个 Bitcoin 市场：

- A：[Bitcoin 在 88,000–90,000 美元之间](https://polymarket.com/event/bitcoin-price-on-december-31/will-the-price-of-bitcoin-be-between-88000-90000-on-december-31)；
- B：[Bitcoin 高于 86,000 美元](https://polymarket.com/event/bitcoin-above-on-december-31/bitcoin-above-86k-on-december-31)。

二者都使用 Binance BTC/USDT 在 12 月 31 日美东中午 12:00 的 1 分钟 K 线最终 Close。逐状态支付为：

| BTC Close | A：88k–90k | B：>86k | YES_B + NO_A |
| --------- | --------: | -----: | -----------: |
| `≤86k`    |         0 |      0 |            1 |
| `86k–88k` |         0 |      1 |            2 |
| `88k–90k` |         1 |      1 |            1 |
| `>90k`    |         0 |      1 |            2 |

因此，理论价格应满足：

```text
price(A) ≤ price(B)
```

如果出现反向价格，例如：

```text
ask(YES_A) = 0.60
ask(YES_B) = 0.45
ask(NO_A)  = 0.42
```

则 `A` 的价格高于 `B`，可以只买入：

```text
YES_B + NO_A
```

组合成本为 `0.45+0.42=0.87`，最低结算支付为 1，因此每份组合至少锁定 `0.13 USDC` 的毛利润。严格的执行条件是：

```text
ask(YES_B) + ask(NO_A) + fees < 1
```

如果只是 `price(A)<price(B)`，这符合严格支配关系的正常价格顺序，并不构成规则套利；还需要额外的概率判断或其他市场关系才能产生交易机会。

## AI native 的关联套利并不现实

上面筛选出来的 关联市场套利，都是通过规则和标签就能发现的机会。有人会问用 AI 来寻找关联市场呢？

几乎所有的 使用 AI 的 “预测市场套利宝典” 都会提到一个例子：

- 特朗普被枪击
- 特朗普访问中国

然而，如果真的用任意一款 agent 去搜索现在 活跃的市场，你是几乎找不到这样完美的语义上强关联的市场的。即使你使用异步的ai筛选来避免策略速度问题，这种机会也是非常少的，找到的关联也并不严谨，只能作为一种对冲组合，很难称之为“套利”。

这是一个很简单的实验，可以自己试一下。

## 下一步

预测市场规则套利是 Agent-based 的基石，后面策略的假设都是建立在这些规则套利机会被充分提取的基础上的。

下一篇我们来总结一下利用 Agent 的搜索和推理能力，预测事件概率作为公允价格，并基于此进行做市来盈利的策略。
