---
title: "【用Rust写一个Dex】（2.4）两阶段交易执行模型"
date: 2025-08-03
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust写一个Dex2.4两阶段交易执行模型"]
---

## 2.4 两阶段交易执行模型

撮合引擎可以匹配订单了，但这里有一个关键问题：**为什么不能在撮合成功后立即执行资金转移，而要分成两个阶段？**

### 无法预知交易对手的账户地址

在去中心化环境中，当用户提交一个订单时，他们无法预先知道：

1.  这个订单会与谁的订单匹配
2.  对手方用户的账户地址
3.  对手方用户的代币账户地址

但是，在 Solana 中修改任何账户都需要在交易中明确指定该账户的地址。这就产生了一个悖论：**撮合前不知道对手是谁，撮合后又无法修改对手的账户**。

### 事件驱动的两阶段执行

### 1. 第一阶段：撮合并生成事件

可能生成的事件类型：

- **完全成交**：双方订单全部成交
- **部分成交**：订单成交部分数量，剩余继续匹配
- **回滚**：主要指的是市价单的 NoMatch 事件和被取消的订单。这些废弃的订单应当回滚

``` rust
// 来源：programs/rust-dex/src/state/event_list.rs
#[derive(Debug)]
pub struct Event {
    pub oppo_user: Pubkey, // 对手方用户地址
    pub buy_quantity: u64, // 买入数量
    pub sell_quantity: u64, // 卖出数量
    pub rollback: bool, // 是否需要回滚
    pub oppo_order_id: u64, // 对手方订单ID
    pub filled: bool, // 当前订单是否完全成交
    pub oppo_filled: bool, // 对手方订单是否完全成交
}

#[account]
pub struct EventList {
    pub oppo_user: [Pubkey; MAX_EVENTS],
    pub buy_quantity: [u64; MAX_EVENTS],
    pub sell_quantity: [u64; MAX_EVENTS],
    pub rollback: [u8; MAX_EVENTS],
    pub oppo_order_id: [u64; MAX_EVENTS],
    pub filled: [u8; MAX_EVENTS],
    pub oppo_filled: [u8; MAX_EVENTS],
    pub user: Pubkey, // 事件所有者
    pub token_buy: Pubkey, // 买入代币类型
    pub token_sell: Pubkey, // 卖出代币类型
    pub order_id: u64, // 原始订单ID
    pub length: u64, // 事件数量
    pub in_use: u8, // 是否正在使用
    pub bump: u8,
}
```

撮合成功后，系统生成事件记录所有需要的账户变更信息，但不立即执行。

### 2. 第二阶段：事件处理和资金转移

在第二阶段，用户明确指定对手方的账户地址，系统验证后执行实际的资金转移。

``` rust
// 来源：programs/rust-dex/src/instructions/consume_events.rs
pub fn consume_event_impl(ctx: Context<ConsumeEvents>, opposite_user_key: Pubkey) -> Result<()> {
    let event_list: &mut EventList = &mut ctx.accounts.event_list;
    let next_event = event_list.pop();

    if let Some(event) = next_event {
        if event.rollback {
            // 处理回滚：解锁用户的资金
            user_token_outcome_ledger.locked_balance -= event.sell_quantity;
            user_token_outcome_ledger.available_balance += event.sell_quantity;
        } else {
            // 处理正常交易：执行资金转移
            if event.oppo_user != opposite_user_key {
                return Err(ErrorCode::InvalidArgument.into());
            }

            // 减少双方的锁定余额
            user_token_outcome_ledger.locked_balance -= event.sell_quantity;
            opposite_user_token_outcome_ledger.locked_balance -= event.buy_quantity;

            // 增加双方的可用余额
            user_token_income_ledger.available_balance += event.buy_quantity;
            opposite_user_token_income_ledger.available_balance += event.sell_quantity;
        }
    }

    if event_list.length() == 0 {
        event_list.close();
    }
    Ok(())
}
```

### 为什么不采用其他方案？

这种两阶段模型虽然增加了一些复杂性，但却是必要的。

如果定义一个巨大的 account 来存储所有用户的余额信息，这样交易匹配之后就能够立即执行，但这样一来：

- 很难支持无限多的用户
- 必然造成单点阻塞：所有交易请求都需要读写这一个 Account，不利于执行层进行并行执行优化

当然，这种两步方案可能会出现恶意用户故意不处理event的情况。恶意用户可以先将价格炒低，然后大量购入一部分资产，并恶意不处理订单。

如果上述情况发生，恶意用户也无法取出他锁定的资产，同时也无法执行新的交易。我们还可以实现订单的超时作废（rust-dex没实现），这样也能解决这个问题。

---

> 本文首发于知乎：[原文链接](http://zhuanlan.zhihu.com/p/1935429471877437064)
