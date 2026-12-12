---
title: "【用Rust实现一个DEX】（1.2）资产质押机制"
date: 2025-08-31
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust实现一个DEX1.2资产质押机制"]
---

完整实现代码供对照阅读：https://github.com/YoungY620/rust-dex

## 1.2 资产质押机制实现

有了代币账户架构的基础，现在要解决第二个问题：用户如何将资产安全地转入 DEX 进行交易？

### 问题：SPL 代币转账的权限控制

在 Solana 中，SPL Token Program 定义了只有代币发送方账户的所有者才能签署 transfer 交易。因此质押需要用户主动调用发起。

### 解决方案：用户授权的原子转账

我们的质押机制通过以下步骤实现：

### 1. 双重余额记录系统

```rust
// 来源：programs/rust-dex/src/state/individual_ledger.rs
#[account]
pub struct IndividualTokenLedgerAccount {
    pub available_balance: u64,   // 可用余额（可以用来下单）
    pub locked_balance: u64,      // 锁定余额（已下单但未成交）
    pub mint_account: Pubkey,     // 代币类型
    pub user_token_account: Pubkey, // 用户的实际代币账户
    pub bump: u8,
}
```

DEX 需要精确跟踪用户的两种余额状态：

- 可用余额：用户可以用来下新订单的资金
- 锁定余额：用户已经下单但还未完全成交的资金

为什么要设计两个余额后面的章节会解释。简单来说，当用户之后发起交易时，我们需要保证交易结算时，用户一定能够支付其承诺数量的token，因此我们需要设计一个质押的机制，并将已经提交到撮合引擎的交易金额锁定。

### 2. 原子转账实现

我们需要防范的非原子操作是：如果恶意用户对质押交易实现了重入攻击，在更新dex余额之后（available balance & locked balance），真正发起转账之前（anchor_spl::token::Transfer），将自己 token account 中的余额全部转移，导致dex中转账失败、状态不一致，之后恶意用户就可以通过withdraw提取资金，而不需要真正质押。

调整一下转账和更新dex状态的顺序，就可以防范上面的情况。

```rust
// 来源：programs/rust-dex/src/instructions/deposit.rs
pub fn deposit_impl(ctx: Context<Deposit>, _mint_account: Pubkey, amount: u64) -> Result<()> {
    msg!("Deposit amount: {}", amount);

    // 执行 SPL Token 转账
    let cpi_accounts = anchor_spl::token::Transfer {
        from: ctx.accounts.user_token_account.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: ctx.accounts.user.to_account_info(), // 用户授权
    };
    let cpi_program = ctx.accounts.token_program.to_account_info();
    let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts);
    token::transfer(cpi_ctx, amount)?;

    // 更新账本记录
    let user_ledger = &mut ctx.accounts.user_token_ledger;
    let vault_ledger = &mut ctx.accounts.vault_token_ledger;
    user_ledger.available_balance = user_ledger.available_balance.checked_add(amount).unwrap();
    vault_ledger.total_balance = vault_ledger.total_balance.checked_add(amount).unwrap();
    Ok(())
}
```

### 3. 账户验证机制

每一个solana合约（称之为instruction），都需要定义一个相应的同名账户校验结构体（如合约deposit对应如下Deposit）。

你可以将一个instruction理解为一个post请求，这个用户校验结构体就是对post请求body字段的约束（相应的，通过instruction函数签名字段传入的类似get请求的param）。

solana支持很多约束，如下的has_one是其中一个。比如在vault_token_ledger的约束中，它的作用是约束vault_token_ledger有一个Pubkey类型字段（叫vault_token_account），与校验结构体中的另一个同名字段（也叫vault_token_account）账户的地址相同。

PS：当然如果不同名还要实现上述约束，可以用自定义约束例如：

```text
constraint = vault_token_ledger.token_account == vault_token_account.key()
```

```rust
// 来源：programs/rust-dex/src/instructions/deposit.rs
#[derive(Accounts)]
#[instruction(_mint_account: Pubkey)]
pub struct Deposit<'info> {
    #[account(
        mut,
        seeds = [VAULT_TOKEN_LEDGER_SEED, _mint_account.key().as_ref()],
        bump = vault_token_ledger.bump,
        has_one = vault_token_account // 验证金库账户匹配
    )]
    pub vault_token_ledger: Account<'info, VaultTokenLedgerAccount>,

    #[account(
        mut,
        seeds = [INDIVIDUAL_TOKEN_LEDGER_SEED, _mint_account.key().as_ref(), user.key().as_ref()],
        bump = user_token_ledger.bump,
        has_one = user_token_account // 验证用户账户匹配
    )]
    pub user_token_ledger: Account<'info, IndividualTokenLedgerAccount>,

    #[account(mut)]
    pub user_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub vault_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,

    #[account(mut)]
    pub user: Signer<'info>, // 用户必须签名
}
```

Anchor 框架的约束机制确保：

- 所有账户地址都通过种子正确派生
- 账户关联关系正确（has_one 约束）
- 用户必须亲自签名授权

这种设计虽然比传统的智能合约 approve + transferFrom 模式复杂一些，但在 Solana 的账户模型下提供了更好的安全性和性能。用户一旦质押成功，资金就安全地存储在 DEX 的金库中，同时在 DEX 的内部账本中获得了相应的余额，保证DEX之后能够顺利实现锁库下单。
