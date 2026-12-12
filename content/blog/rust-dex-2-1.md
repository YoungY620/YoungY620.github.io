---
title: "【用Rust实现一个Dex】（2.1） 订单簿基础原理"
date: 2025-08-03
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust实现一个Dex2.1-订单簿基础原理"]
---

完整代码以供参考：[github.com/YoungY620/rust-dex](https://github.com/YoungY620/rust-dex)

## 2.1 订单簿基础原理

有了资产管理的基础设施，现在要解决核心问题：**如何实现一个能够自动匹配买卖订单的交易机制？**

### 问题：什么是订单簿？

想象一个传统的股票交易所，投资者可以提交两种类型的订单：

- **买单**：我愿意以某个价格买入某数量的股票
- **卖单**：我愿意以某个价格卖出某数量的股票

订单簿就是一个记录所有待成交订单的系统，它需要：

1.  快速找到最优价格的订单
2.  当新订单到来时进行自动匹配
3.  支持部分成交和完全成交

### 基于优先级队列的订单簿

### 1. 订单数据结构设计

``` rust
// 来源：programs/rust-dex/src/state/order_node.rs
#[zero_copy]
#[derive(Debug, Default)]
pub struct OrderNode {
    pub id: u64, // 订单唯一标识
    pub buy_quantity: u64, // 想要买入的数量
    pub sell_quantity: u64, // 愿意卖出的数量
    pub buy_token: Pubkey, // 买入代币类型
    pub sell_token: Pubkey, // 卖出代币类型
    pub owner: Pubkey, // 订单所有者
    pub timestamp: i64, // 下单时间
}
```

这个设计巧妙地统一了买单和卖单：

- **买单**：用 `sell_quantity` 个 `sell_token` 换取 `buy_quantity` 个 `buy_token`
- **卖单**：用 `buy_quantity` 个 `buy_token` 换取 `sell_quantity` 个 `sell_token`

这样做的好处是，这样的 order heap 不包含任何交易方向的信息，同一个order heap既可以作为买单队列，又可以作为卖单队列。当需要处理交易时，可以按照需要装配在撮合引擎中。

### 2. 价格计算逻辑

不过，单纯的买量和卖量，无法反映订单的价格高低，因此需要实现一个转换的函数。

``` rust
// 来源：programs/rust-dex/src/state/order_node.rs
impl OrderNode {
    pub fn buy_price(&self) -> f64 {
        if self.sell_quantity == 0 {
            0.0
        } else if self.buy_quantity == 0 {
            INFINITY as f64
        } else {
            self.sell_quantity as f64 / self.buy_quantity as f64
        }
    }

    pub fn sell_price(&self) -> f64 {
        if self.buy_quantity == 0 {
            0.0
        } else if self.sell_quantity == 0 {
            INFINITY as f64
        } else {
            self.buy_quantity as f64 / self.sell_quantity as f64
        }
    }
}
```

价格的计算反映了交易的本质：

- **buy_price()**: 每单位买入代币需要付出多少卖出代币
- **sell_price()**: 每单位卖出代币能获得多少买入代币

### 3. 订单优先级规则

``` rust
// 来源：programs/rust-dex/src/state/order_node.rs
impl Ord for OrderNode {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        let self_price = self.buy_price() as f64;
        let other_price = other.buy_price() as f64;

        return if self_price > other_price {
            Ordering::Greater // 愿意出更高价格的买单优先
        } else if self_price < other_price {
            Ordering::Less
        } else {
            other.timestamp.cmp(self.timestamp) // 价格相同时，早下单的优先
        };
    }
}
```

这个排序规则确保：

1.  **价格优先**：愿意出更高价格的买方优先匹配
2.  **时间优先**：相同价格时，早下单的用户优先

### 4. 堆数据结构实现

``` rust
// 来源：programs/rust-dex/src/state/orderheap.rs
pub trait OrderHeap {
    fn add_order(&mut self, order: OrderNode) -> Result<()>;
    fn remove_order(&mut self, id: u64) -> Result<OrderNode>;
    fn get_best_order(&self) -> Option<&OrderNode>;
    fn get_best_order_mut(&mut self) -> Option<&mut OrderNode>;
    fn len(&self) -> usize;
    fn get_order_by_id(&self, id: u64) -> Option<&OrderNode>;
}

#[zero_copy]
#[derive(Debug)]
pub struct OrderHeapImpl {
    pub orders: [OrderNode; ORDER_HEAP_CAPACITY], // 订单数组
    pub bitmap: [u8; ORDER_HEAP_CAPACITY], // 订单状态标记
    pub size: u64, // 当前订单数量
}
```

使用堆数据结构的优势： - **获取最优订单**：O(1) 时间复杂度 - **插入新订单**：O(log n) 时间复杂度 - **删除订单**：O(log n) 时间复杂度（需要先查找）

### 5. 限价单与市价单的处理差异

**限价单**（Limit Order）：

- 指定明确的价格和数量
- 如果不能立即完全匹配，剩余部分会留在订单簿中等待
- 提供了价格保护，不会以比预期更差的价格成交

**市价单**（Market Order）：

- 只指定数量，接受当前市场最优价格
- 会立即与订单簿中最优的对手订单匹配
- 如果不能完全匹配，剩余部分会被取消（在我们的实现中）

### 订单匹配的逻辑

1.  **新买单到来**：与卖单队列中价格最低的订单尝试匹配
2.  **新卖单到来**：与买单队列中价格最高的订单尝试匹配
3.  **部分成交**：如果订单只能部分匹配，更新剩余数量并继续匹配
4.  **完全成交**：如果订单完全匹配，从订单簿中移除

具体实现使用了一种递归的方式：

- 当一个订单进入，发现无法匹配，则退出
- 但如果订单簿中的最优订单 能够完全匹配，则匹配完成后退出
- 如果是部分匹配，将剩余的订单再次执行上述操作，因此这本质上是一个递归的逻辑。

如下所示：

``` rust
// programs\rust-dex\src\matching_engine.rs
fn process_market_order(
    buy_queue: &mut dyn OrderHeap,
    sell_queue: &mut dyn OrderHeap,
    mut order: OrderNode,
    result: &mut OrderProcessResult
) {
    if result.len() + 2 > MAX_EVENTS {
        result.push(Result::Err(OrderFailure::TooManyEvents{
            who: order.owner,
            _order_id: order.id,
            _order_type: OrderType::Market,
            sell_quantity: order.sell_quantity,
            buy_quantity: order.buy_quantity,
        }));
        return;
    }
    if let Some(_opposite_order) = sell_queue.get_best_order() {
        let completed = Self::order_match(&mut order, sell_queue, result, OrderType::Market);

        if !completed {
            Self::process_market_order(buy_queue, sell_queue, order, result);
        }
    } else {
        result.push(Result::Err(OrderFailure::NoMatch{
            who: order.owner,
            _order_id: order.id,
            _order_type: OrderType::Market,
            sell_quantity: order.sell_quantity,
            buy_quantity: order.buy_quantity,
        }));
        emit!(NoMatchedOrderEvent::from_order_node(&order, OrderType::Market));
    }
}


fn process_limit_order(
    buy_queue: &mut dyn OrderHeap,
    sell_queue: &mut dyn OrderHeap,
    mut order: OrderNode,
    result: &mut OrderProcessResult,
    user_orderbook: &mut UserOrderbook
) {
    if let Some(sell_order) = sell_queue.get_best_order() {
        let match_available = sell_order.buy_price() >= order.sell_price();
        if result.len() + 2 > MAX_EVENTS {
            result.push(Result::Err(OrderFailure::TooManyEvents{
                who: order.owner,
                _order_id: order.id,
                _order_type: OrderType::Limit,
                sell_quantity: order.sell_quantity,
                buy_quantity: order.buy_quantity,
            }));
            return;
        }
        if match_available {
            let completed = Self::order_match(&mut order, sell_queue, result, OrderType::Limit);

            if !completed {
                Self::process_limit_order(buy_queue, sell_queue, order, result, user_orderbook);
            }
        } else {
            if let Err(_) = buy_queue.add_order(order) {
                result.push(Result::Err(OrderFailure::OrderHeapFull{
                    who: order.owner,
                    _order_id: order.id,
                    _order_type: OrderType::Limit,
                    sell_quantity: order.sell_quantity,
                    buy_quantity: order.buy_quantity,
                }));
            } else {
                user_orderbook.add_order(order.id as u128).unwrap();
            }
        }
    } else {
        if let Err(_) = buy_queue.add_order(order) {
            result.push(Result::Err(OrderFailure::OrderHeapFull{
                who: order.owner,
                _order_id: order.id,
                _order_type: OrderType::Limit,
                sell_quantity: order.sell_quantity,
                buy_quantity: order.buy_quantity,
            }));
        } else {
            user_orderbook.add_order(order.id as u128).unwrap();
        }
    }
}
```

这种基于优先级队列的设计为去中心化交易提供了高效、公平的撮合机制，确保了最优价格优先和时间优先的传统交易原则。

---

> 本文首发于知乎：[原文链接](http://zhuanlan.zhihu.com/p/1935417838446833756)
