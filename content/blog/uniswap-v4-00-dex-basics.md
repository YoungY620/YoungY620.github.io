---
title: "Uniswap v4 源码解析系列：00 - DEX基础概念入门"
date: 2025-08-10
tags: [Uniswap, DEX, 源码解析]
author: "杨翌"
aliases: ["blog/Uniswap-v4-源码解析系列-00---DEX基础概念入门"]
---

## 前言

在这个AI的时代，源码解析好像也没有什么必要了，不过文字是思维的边界，写出来还是会让理解更清晰的。如有错误请批评指正吧

重要假设：我们假设您对区块链有基本了解（知道什么是智能合约、代币等），但对DEX和Uniswap完全陌生。我们将从最基础的概念开始，不要求您了解任何之前版本的Uniswap。

## 什么是交易所？

在理解去中心化交易所 之前，我们先回顾一下传统交易所的概念：

传统交易所（如股票交易所、外汇交易所）是一个中心化的平台，买家和卖家在这里交易资产。交易所的主要功能包括：

- 撮合买卖订单
- 确保交易安全
- 提供流动性
- 收取交易费用

例如，如果你想买100股苹果股票：

- 你在交易所下单："我要用$15000买100股苹果股票"
- 交易所寻找愿意以$150/股卖出苹果股票的卖家
- 找到匹配后，交易所撮合成交
- 交易所收取手续费

## 什么是去中心化交易所(DEX)？

去中心化交易所(Decentralized Exchange, DEX) 是运行在区块链上的交易协议，通过智能合约自动执行交易，无需中央权威机构控制。

### 用一个生活化的例子来理解

想象一下，Alice 有 100 个苹果，Bob 有 200 个橙子，他们想要交换：

传统模式（类似中心化交易所）：

- 他们需要找到一个中介（比如水果市场管理员）
- 中介帮他们找到合适的交换比例
- 中介暂时保管他们的水果
- 完成交换后，中介收取服务费

DEX模式：

- Alice 和 Bob 直接通过一个"智能合约水果池"交互
- 这个池子里已经有其他人放入的各种水果
- 合约根据池子里水果的数量自动计算交换比例
- 交换立即执行，无需中介保管资产
- 手续费自动分配给向池子贡献水果的人

## DEX 的核心概念

### 1. 自动做市商(AMM, Automated Market Maker)

传统交易所使用订单簿模式：

```text
买单队列：
- Alice: 愿意用 $1,990 买 1 ETH
- Bob: 愿意用 $1,980 买 1 ETH
卖单队列：
- Carol: 愿意用 $2,010 卖 1 ETH
- Dave: 愿意用 $2,020 卖 1 ETH
```

系统会撮合最接近的买卖价格。

DEX 使用自动做市商模式：

- 不需要订单簿
- 使用数学公式自动定价
- 最常见的公式：x * y = k（恒定乘积公式）

### 为什么DEX不能用订单簿模式？

看到这里，您可能会疑惑：既然传统交易所的订单簿模式工作得很好，为什么DEX不能直接使用同样的方式呢？答案与区块链和智能合约的根本特性有关。

主要原因：

1. Gas费用问题

- 传统交易所：下单、撤单、修改订单都是免费的
- 区块链：每个操作都需要支付Gas费（$5-50每次）

2. 区块时间延迟

- 传统交易所：毫秒级撮合
- 区块链：10-60秒确认时间，期间价格可能大幅变化

3. 抢跑攻击(MEV)问题

- 由于区块链本身的设计，链上存储的订单簿是公开的
- 机器人可以看到你的订单在内存池中等待，并快速提交更优价格"抢跑"你的订单
- 在传统金融中这是违法的，但在区块链上很难防范
- 虽然AMM中依然可以进行MEV，单相比于订单簿门槛还是更高一些，同时也有更多的防范手段

4. 存储成本高昂

```solidity
// 每个订单需要存储大量数据，成本很高
struct Order {
    address user;   // 32 bytes
    uint256 amount; // 32 bytes
    uint256 price;  // 32 bytes
    // ... 更多字段
}

// 相比之下，AMM只需要：
uint256 reserve0; // 32 bytes
uint256 reserve1; // 32 bytes
```

5. 流动性提供方式不同

- 订单簿：需要专业做市商7×24小时主动管理
- AMM：普通用户可以被动提供流动性，不需要主动管理

具体例子：假设Alice想卖1个ETH：

- 订单簿模式：下单($20 Gas) → 等待 → 价格变化 → 撤单重新下($20 Gas) → 重复...
- AMM模式：直接交换($20 Gas) → 立即完成

### 2. 流动性池(Liquidity Pool)

流动性池是存储两种代币的智能合约。举个例子，ETH/USDC 池：

- 池子里有 100 ETH 和 200,000 USDC
- 当前比例：1 ETH = 2,000 USDC
- 用户可以用 ETH 换 USDC，或用 USDC 换 ETH

### 3. 流动性提供者(Liquidity Provider, LP)

LP 是向池子提供代币的用户：

- 他们需要同时存入两种代币（如 10 ETH + 20,000 USDC）
- 作为回报，他们获得交易手续费的分成
- 他们承担无常损失的风险（稍后解释）

### 4. 恒定乘积公式详解

这是DEX的核心算法，让我们用具体数字来理解：

初始状态：

- ETH 数量：100 个
- USDC 数量：200,000 个
- k = 100 × 200,000 = 20,000,000

交易场景：有人用 10 ETH 换 USDC

- 新的 ETH 数量：100 + 10 = 110 个
- 根据 x × y = k 公式，新的 USDC 数量必须是：20,000,000 ÷ 110 ≈ 181,818 个
- 用户得到的 USDC：200,000 - 181,818 = 18,182 USDC
- 有效交换价格：18,182 ÷ 10 = 1,818 USDC per ETH

注意：价格从原来的 2,000 USDC/ETH 下降到了 1,818 USDC/ETH，这就是滑点现象。

### 5. 什么是滑点(Slippage)？

滑点是指交易前的预期价格与实际执行价格之间的差异：

- 小额交易：滑点很小，价格几乎不变
- 大额交易：滑点较大，会明显影响价格

这是AMM机制的自然特性，大额交易会"推动"价格变化。

### 6. 什么是无常损失(Impermanent Loss)？

当流动性提供者存入代币后，如果两种代币的价格比例发生变化，他们可能会面临损失：

举例说明：

- LP存入时：1 ETH = 2,000 USDC
- LP存入：1 ETH + 2,000 USDC，总价值 = $4,000
- 一周后：1 ETH = 4,000 USDC（ETH价格翻倍）
- 如果LP只是持有代币：1 ETH + 2,000 USDC = $6,000
- 但在池子里，由于套利者的操作，池子变成了：0.707 ETH + 2,828 USDC ≈ $5,656

损失：$6,000 - $5,656 = $344（约5.7%）

这就是为什么叫"无常"损失——如果价格回到原点，损失就消失了。

## DEX 必须具备的基本功能

现在我们理解了基本概念，让我们看看一个DEX需要实现哪些核心功能：

### 1. 池子管理功能

```solidity
// 创建新的交易对
function createPool(address tokenA, address tokenB, uint24 fee) external;

// 向池子添加流动性
function addLiquidity(
    address tokenA,
    address tokenB,
    uint256 amountA,
    uint256 amountB
) external returns (uint256 liquidity);

// 从池子移除流动性
function removeLiquidity(
    address tokenA,
    address tokenB,
    uint256 liquidity
) external returns (uint256 amountA, uint256 amountB);
```

### 2. 代币交换功能

```solidity
// 用精确数量的 tokenA 换取 tokenB
function swapExactTokensForTokens(
    uint256 amountIn,
    uint256 amountOutMin, // 最少要获得的代币数量（滑点保护）
    address tokenA,
    address tokenB
) external returns (uint256 amountOut);

// 换取精确数量的 tokenB，最多花费的 tokenA
function swapTokensForExactTokens(
    uint256 amountOut,
    uint256 amountInMax, // 最多愿意花费的代币数量
    address tokenA,
    address tokenB
) external returns (uint256 amountIn);
```

### 3. 价格查询功能

```solidity
// 查询交换能得到多少代币（不执行交易）
function getAmountOut(
    uint256 amountIn,
    address tokenA,
    address tokenB
) external view returns (uint256 amountOut);

// 查询获得指定数量代币需要花费多少
function getAmountIn(
    uint256 amountOut,
    address tokenA,
    address tokenB
) external view returns (uint256 amountIn);
```

### 4. 手续费机制

```solidity
// 设置交易手续费率
function setFee(address tokenA, address tokenB, uint24 fee) external;

// 收集手续费
function collectFees(address tokenA, address tokenB) external;
```

## 为什么需要这么复杂的设计？

您可能会问：为什么不直接让用户互相交换代币？答案是流动性问题：

没有DEX：

- Alice 想在晚上11点用 ETH 换 USDC，但此时没有人在线想要 ETH
- Bob 想在周末用 USDC 换 ETH，但此时没有人想要 USDC
- 他们需要等待，或者找不到交易对手
- 价格发现困难，每笔交易都需要谈判

有了DEX：

- 流动性提供者预先在池子里放了大量的 ETH 和 USDC
- Alice 和 Bob 可以随时与池子交易，24/7 可用
- 价格由算法自动计算，公平透明
- 流动性提供者获得手续费作为回报，形成良性循环

现在我们理解了DEX的基本概念和原理。在下一篇文章中，我们将开始分析 Uniswap v4 的源码，看看这些理论是如何在代码中实现的。

我们将从最核心的 PoolManager 合约开始，了解 Uniswap v4 如何通过单例模式设计来管理所有的交易池，以及这种设计带来的优势。
