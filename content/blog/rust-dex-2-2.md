---
title: "【用Rust写一个Dex】（2.2）去中心化订单簿的数据结构选择"
date: 2025-08-03
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust写一个Dex2.2去中心化订单簿的数据结构选择"]
---

## 2.2 去中心化订单簿的数据结构选择

理解了订单簿的基本原理后，我们面临一个实际的技术挑战：**在 Solana 的账户大小限制下，如何高效地存储和管理大量订单？**

### 问题：Solana 账户大小限制

与以太坊不同，Solana 对单个账户的大小有严格限制：

- 默认最大账户大小为 **10MB**，而如果通过PDA派生然后初始化账户，则只能创建 **10KB** 的空间
- 账户需要在创建时预分配空间
- 超大账户也会导致运行时栈溢出问题

对于一个活跃的交易对，可能同时存在数百甚至数千个待成交订单，这给数据结构设计带来了挑战。

### 基于堆的紧凑存储

上一章实际上已经给出了订单堆（OrderHeap）的实现，下面来分析维护订单堆的复杂度。

### 2. 堆数据结构的时间复杂度分析

``` rust
// 来源：programs/rust-dex/src/state/orderheap.rs
impl OrderHeap for OrderHeapImpl {
    fn add_order(&mut self, order: OrderNode) -> Result<()> {
        // 插入新订单：O(log n)
        let idx = self.size as usize;
        if idx >= ORDER_HEAP_CAPACITY {
            return Err(ErrorCode::OrderHeapFull.into());
        }

        self.orders[idx] = order;
        self.bitmap[idx] = 1;
        self.size += 1;

        // 上浮操作维护堆性质
        let mut i = idx;
        while i > 0 {
            let parent = (i - 1) / 2;
            if self.item_gt(i, parent) {
                self.orders.swap(i, parent);
                self.bitmap.swap(i, parent);
                i = parent;
            } else {
                break;
            }
        }
        Ok(())
    }

    fn get_best_order(&self) -> Option<&OrderNode> {
        // 获取最优订单：O(1)
        for i in 0..self.size as usize {
            if self.bitmap[i] == 1 {
                return Some(&self.orders[i]);
            }
        }
        None
    }
}
```

**时间复杂度总结**：

- **插入订单**：O(log n) - 需要维护堆性质
- **获取最优订单**：O(1) - 直接访问堆顶
- **删除指定订单**：O(n) - 需要先查找，然后重新堆化
- **空间复杂度**：O(n) - 线性存储

虽然堆在删除特定订单时性能不是最优的，但考虑到订单取消的频率相对较低，这是一个可接受的权衡。更重要的是，这种设计为将来的优化和扩展留下了充分的空间。

### OrderHeap Trait 方法实现

以下是 `OrderHeap` trait 中对外暴露的必需方法及其在 `OrderHeapImpl` 中的实现：

``` rust
pub trait OrderHeap {
    /// 插入新订单，返回 Err(OrderHeapFull) 如果队列已满
    fn add_order(&mut self, order: OrderNode) -> Result<()>;

    /// 删除指定 ID 的订单，返回被删除的 OrderNode 或 Err(OrderNotFound)
    fn remove_order(&mut self, id: u64) -> Result<OrderNode>;

    /// 获取最优订单的引用（不移除），如果为空返回 None
    fn get_best_order(&self) -> Option<&OrderNode>;

    /// 获取最优订单的可变引用，用于修改订单节点
    fn get_best_order_mut(&mut self) -> Option<&mut OrderNode>;

    /// 返回当前订单数量
    fn len(&self) -> usize;

    /// 按 ID 查找订单，返回匹配的引用或 None
    fn get_order_by_id(&self, id: u64) -> Option<&OrderNode>;
}
```

下面展示 `OrderHeapImpl` 中各方法的关键实现：

``` rust
// 删除指定订单：查找 + 替换根节点 + 下沉 O(n + log n)
fn remove_order(&mut self, id: u64) -> Result<OrderNode> {
    let idx = (0..self.size as usize).find(|&i| self.orders[i].id == id);
    if idx.is_none() {
        return Err(ErrorCode::OrderNotFound.into());
    }
    let idx = idx.unwrap();
    let removed = self.orders[idx];
    self.bitmap[idx] = 0; // 标记为已删除
    // 将最后一个元素移到被删除位置
    if idx != self.size as usize - 1 {
        self.orders[idx] = self.orders[self.size as usize - 1];
        self.bitmap[idx] = self.bitmap[self.size as usize - 1];
    }
    self.size -= 1;

    // 下沉维护堆性质
    let mut i = idx;
    loop {
        let left = 2 * i + 1;
        let right = 2 * i + 2;
        let mut largest = i;

        if left < self.size as usize && self.bitmap[left] == 1 && self.item_gt(left, largest) {
            largest = left;
        }
        if right < self.size as usize && self.bitmap[right] == 1 && self.item_gt(right, largest) {
            largest = right;
        }

        if largest != i {
            self.orders.swap(i, largest);
            self.bitmap.swap(i, largest);
            i = largest;
        } else {
            break;
        }
    }

    Ok(removed)
}

// 获取最优订单：直接返回堆顶 O(1)
fn get_best_order(&self) -> Option<&OrderNode> {
    if self.size > 0 && self.bitmap[0] == 1 {
        Some(&self.orders[0])
    } else {
        None
    }
}

// 返回当前大小
fn len(&self) -> usize { self.size as usize }

// 按 ID 查找订单引用 O(n)
fn get_order_by_id(&self, id: u64) -> Option<&OrderNode> {
    self.orders[..self.size as usize]
        .iter()
        .find(|&order| order.id == id)
}
```

---

> 本文首发于知乎：[原文链接](http://zhuanlan.zhihu.com/p/1935421760142053877)
