---
title: "【用Rust实现一个Dex】（2.3）撮合逻辑与存储分离设计"
date: 2025-08-03
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust实现一个Dex2.3撮合逻辑与存储分离设计"]
---

## 2.3 撮合逻辑与存储分离设计

有了高效的数据结构后，现在要解决一个架构问题：**如何设计一个灵活的撮合系统，既能处理不同的交易对，又能保持代码的简洁性？**

### 订单队列的对称性挑战

前面章节提到了一个问题：同一个 order book，对于某些请求来说是**卖方队列**，而对于另一些请求则变成了**买方队列**。这带来了订单队列角色的对称性挑战。

因此，我们的办法是将**撮合引擎**和**订单队列**两者分离。当接收到请求后，动态构造一个撮合引擎，并将所需的买方队列和卖方队列装配到撮合引擎中，实现灵活的队列角色分配。

### 统一的撮合引擎设计

### 1. 临时 OrderBook 组装机制

``` rust
// 来源：programs/rust-dex/src/matching_engine.rs
pub struct MatchingEngine<'a> {
    pub _buy_token: Pubkey,
    pub _sell_token: Pubkey,
    pub buy_queue: &'a mut dyn OrderHeap, // 买方队列的可变引用
    pub sell_queue: &'a mut dyn OrderHeap, // 卖方队列的可变引用
    pub user_orderbook: &'a mut UserOrderbook,
}

impl<'a> MatchingEngine<'a> {
    pub fn new(
        buy_token: Pubkey,
        sell_token: Pubkey,
        buy_queue: &'a mut dyn OrderHeap,
        sell_queue: &'a mut dyn OrderHeap,
        user_orderbook: &'a mut UserOrderbook
    ) -> Self {
        Self {
            _buy_token: buy_token,
            _sell_token: sell_token,
            buy_queue,
            sell_queue,
            user_orderbook,
        }
    }
}
```

撮合引擎不直接拥有订单队列，而是接受队列的可变引用。这种设计允许我们在运行时动态组装订单簿。

### 2. 订单队列的对称性实现

``` rust
// 来源：programs/rust-dex/src/instructions/place_limit_order.rs
pub fn place_limit_order_impl(
    ctx: Context<PlaceLimitOrder>,
    base: Pubkey,
    quote: Pubkey,
    side: String,
    price: f64,
    amount: u64
) -> Result<()> {
    // 根据订单方向动态确定买卖代币
    let token_buy = if side == "buy" { base } else { quote };
    let token_sell = if side == "sell" { base } else { quote };

    // 计算实际的买卖数量
    let buy_amount = if side == "buy" {
        amount
    } else {
        (amount as f64 * price) as u64 // 卖单：期望收到的 quote 代币数量
    };

    let sell_amount = if side == "sell" {
        amount
    } else {
        (amount as f64 * price) as u64 // 买单：需要支付的 quote 代币数量
    };
}
```

关键在于：**任何订单都可以用统一的 (buy_token, sell_token, buy_amount, sell_amount) 四元组表示**，无论它来自哪个交易对或哪个方向。

### 3. 动态队列分配逻辑

实际如文章开头展示的限价单合约处理逻辑。合约会根据输入判断谁是买方队列、谁是卖方队列。

``` rust
// 伪代码：运行时决定队列角色
match (order.buy_token, order.sell_token) {
    (base_token, quote_token) => {
        // 这是一个标准方向的订单
        let mut engine = MatchingEngine::new(
            base_token,
            quote_token,
            &mut token_pair.order_heap, // base -> quote 队列
            &mut quote_pair.order_heap, // quote -> base 队列
            user_orderbook
        );
    },
    (quote_token, base_token) => {
        // 这是一个反向订单，交换队列角色
        let mut engine = MatchingEngine::new(
            quote_token,
            base_token,
            &mut quote_pair.order_heap, // quote -> base 队列
            &mut token_pair.order_heap, // base -> quote 队列
            user_orderbook
        );
    }
}
```

这种设计确保了 A/B 和 B/A 订单可以在同一个订单簿中匹配，避免了分别构建两个不同的撮合引擎，最终造成流动性分割。

### 4. 撮合算法的通用实现

在撮合引擎中，对于交易的处理就屏蔽了订单的base、quote和方向，只关注传入订单和队列中的订单希望用多少 sell token 换取多少 buy token。

``` rust
// 来源：programs/rust-dex/src/matching_engine.rs
fn process_limit_order(
    buy_queue: &mut dyn OrderHeap,
    sell_queue: &mut dyn OrderHeap,
    mut order: OrderNode,
    result: &mut OrderProcessResult,
    user_orderbook: &mut UserOrderbook
) {
    if let Some(sell_order) = sell_queue.get_best_order() {
        let match_available = sell_order.buy_price() >= order.sell_price();

        if match_available {
            // 执行匹配
            let completed = Self::order_match(&mut order, sell_queue, result, OrderType::Limit);

            if !completed {
                // 如果订单未完全成交，递归处理剩余部分
                Self::process_limit_order(buy_queue, sell_queue, order, result, user_orderbook);
            }
        } else {
            // 无法匹配，添加到买方队列等待
            if let Err(_) = buy_queue.add_order(order) {
                result.push(Result::Err(OrderFailure::OrderHeapFull{ /* ... */ }));
            } else {
                user_orderbook.add_order(order.id as u128).unwrap();
            }
        }
    }
}
```

撮合逻辑完全独立于具体的交易对，只关注订单的价格和数量关系。

这种分离设计体现了良好的软件架构原则：**关注点分离**。存储层负责高效的数据管理，逻辑层负责复杂的撮合算法，两者通过清晰的接口进行交互，既保证了性能又维持了代码的可维护性。

---

> 本文首发于知乎：[原文链接](http://zhuanlan.zhihu.com/p/1935424976300799027)
