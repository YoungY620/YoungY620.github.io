---
title: "【用Rust实现一个DEX】（1.1）Solana 自定义代币系统：SPL Token"
date: 2025-08-24
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust实现一个DEX1.1Solana-自定义代币系统-SPL-Token"]
---

## 前言

前段时间看了一个去中心化交易所 Uniswap-v4 的实现：

Uniswap v4 源码解析系列：01 - PoolManager核心架构与单例模式

Uniswap 是一个 AMM-based 的链上交易合约。

下面我要尝试实现的是一个基于订单簿的链上交易合约。同样都是DEX，原理是不一样的。

完整实现代码：https://github.com/YoungY620/rust-dex

我们现在开始：

## 1.1 Solana 自定义代币系统理解

在开始构建订单簿 DEX 之前，我们需要解决一个基础问题：如何在 Solana 上管理用户的代币资产？

### 问题：Solana 代币模型与以太坊的根本差异

在以太坊上，如果你要构建一个 DEX，用户的 ERC-20 代币余额直接存储在代币合约中，通过一个映射 mapping(address => uint256) 记录每个用户的余额。同时，合约账户可以被当作是特殊的账户，且一个账户在 evm 中就可以作为所有ERC-20 token的钱包使用。

但 Solana 的代币系统完全不同，首先 solana 的“账户”（account）就和evm完全不同。它既是一个钱包的概念，又是一个存储的概念。

- 每个 Account 都是一个原生的 SOL 钱包，这点和 EVM 相同
- Solana 中的每个数据的存储，都需要申请相应的 Account，它实际上抽象了链上的一块存储区域

在 Solana 中，要定义、拥有一个自定义代币（SPL代币），需要涉及两种 Account：

- 每种代币都有一个铸造账户（Mint Account）定义代币属性
- 代币余额存储在代币账户中（Token Account），而不是像ERC-20中所有月信息存在智能合约中
- 实现代币状态维护的系统合约账户（SPL Token Program）。Solana中代码也是一种特殊 Account，所有合约都公用这一个合约账户

可见，Solana 的 SPL 协议中，代币的定义、代笔的余额管理、代币的转帐逻辑实现（合约）是分开的。是的，在 solana中 状态 和 读写状态的代码 也是分开的。

所以为了管理每一种token，我们需要定义：

## 三层账户架构设计

我们的 DEX 需要管理三个层面的账户：

- 用户个人代币账户（IndividualLedgerAccount）
- 用户代币余额账户（IndividualTokenLedgerAccount）
- DEX 金库代币账户（VaultTokenLedgerAccount）

### 1. 用户个人代币账户注册

```rust
// 来源：programs/rust-dex/src/state/individual_ledger.rs
#[account]
pub struct IndividualLedgerAccount {
    pub tokens: [Pubkey; MAX_TOKEN_MINTS], // 用户支持的代币列表
    pub next_index: u16,                   // 下一个可用索引
    pub bitmap: [u8; MAX_TOKEN_MINTS],     // 代币使用状态标记
    pub bump: u8,
}

impl IndividualLedgerAccount {
    pub fn add_token(&mut self, token: Pubkey) -> Result<()> {
        if self.next_index as usize == MAX_TOKEN_MINTS {
            return Err(ErrorCode::MaxTokensReached.into());
        }
        self.tokens[self.next_index as usize] = token;
        self.bitmap[self.next_index as usize] = 1; // 标记为已使用
        self.next_index += 1;
        Ok(())
    }
}
```

每个用户都需要一个 IndividualLedgerAccount 来记录他们拥有的代币种类。

### 2. 用户代币余额账户

```rust
// 来源：programs/rust-dex/src/state/individual_ledger.rs
pub const INDIVIDUAL_TOKEN_LEDGER_SEED: &[u8] = b"individual_token_ledger";

#[account]
pub struct IndividualTokenLedgerAccount {
    pub available_balance: u64,
    pub locked_balance: u64,
    pub mint_account: Pubkey,
    pub user_token_account: Pubkey,
    pub bump: u8,
}
```

对于每种代币，用户需要一个独立的账户来记录在 DEX 中的余额。这个账户的地址通过用户地址和代币铸造地址共同派生生成。

### 3. DEX 金库代币账户

DEX 本身也需要为每种代币创建金库账户来实际持有用户质押的资产：

```rust
// 来源：programs/rust-dex/src/state/vault_token_ledger.rs
pub const VAULT_TOKEN_LEDGER_SEED: &[u8] = b"vault_token_ledger";

#[account]
pub struct VaultTokenLedgerAccount {
    pub total_balance: u64,          // 记录总的代币数量
    pub mint_account: Pubkey,        // 对应的代币铸造账户
    pub vault_token_account: Pubkey, // 实际持有代币的账户地址
    pub bump: u8,
    pub authority_bump: u8,          // 金库账户的权限 bump
}
```

这种设计看起来复杂，但它是 Solana 账户模型下实现去中心化 DEX 的必要架构。接下来我们将看到如何基于这个架构实现资产的质押和提现功能。
