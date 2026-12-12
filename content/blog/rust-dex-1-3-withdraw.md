---
title: "【用Rust实现一个DEX】（1.3）去中心化提现机制"
date: 2025-09-07
tags: [Rust, DEX, Solana]
author: "杨翌"
aliases: ["blog/用Rust实现一个DEX1.3去中心化提现机制"]
---

还是放上代码以供参考：https://github.com/YoungY620/rust-dex

## 1.3 去中心化提现机制

质押机制解决了资金流入的问题，但如何实现资金的安全流出同样关键。这里面临一个核心挑战：DEX 合约如何在没有人工干预的情况下，安全地将资金返还给用户？

### 问题：谁来为提现交易签名？

在传统的中心化交易所中，提现需要交易所的私钥签名。但在去中心化环境中：

- 不能有任何个人或实体持有能够转移所有用户资金的私钥
- 必须确保只有用户本人才能提取自己的资金

上一节我们知道只有发送方能够签署交易，但如果我们部署一个值守服务来签署交易，那么就失去去中心化了。

### 解决方案：PDA (Program Derived Address) 权限控制

Solana 提供了一种优雅的解决方案：程序派生地址(PDA)，并通过它允许程序本身作为某些账户的"所有者"。

### PDA 的基本原理

在理解具体实现之前，我们需要先了解 PDA 的核心工作机制：

#### 什么是 PDA？

PDA 是一种特殊的账户地址，它具有以下特性：

- 确定性生成：给定相同的种子，总是生成相同的地址
- 无私钥对应：PDA 地址不在椭圆曲线上，因此没有对应的私钥
- 程序控制：只有生成 PDA 的程序才能重新正确生成它

简化理解：

```text
PDA_address = hash(seeds + program_id + bump)
```

其中：

- seeds：一组字节数组，用于确保地址的唯一性
- program_id：创建 PDA 的程序 ID
- hash：哈希函数

由于哈希结果可能落在椭圆曲线上（有对应私钥），系统会计算 bump：

1. 从 255 开始递减尝试不同的 bump 值
2. 将 bump 作为额外种子加入哈希计算
3. 直到找到一个不在椭圆曲线上的地址
4. 这个地址就是最终的 PDA

### 用 PDA 作为金库账户的授权账户

在Solana中允许使用PDA来为转账交易签名。由于 PDA 只能由生成它的 program 再次重新生成，同时因为 PDA 本身不需要私钥，只要 seeds 正确、程序有权限，程序就能用 PDA 作为 authority 进行代币操作。CPI 会自动完成签名验证和权限检查，无需人工干预。

总之，你可以确定这是一种去中心化 withdraw 的实现方式。

### 1. 在注册 token 时初始化 DEX 金库 authority

几个关键点：

- 这里的 vault_token_authority 实际上并没有被分配内存，所以使用了 UncheckedAccount
- 这种用法需要加上 `/// CHECK:` 注释，否则会报错
- 因为 authority 并没有一个实体用来保存计算出的 bump，派生 PDA 时产生的 bump 被存在 dex token ledger 的account中

```rust
// 来源：programs/rust-dex/src/instructions/register_vault_token_ledger.rs
pub fn register_vault_token_ledger_impl(ctx: Context<RegisterVaultTokenLedger>) -> Result<()> {
    // 省略
    vault_token_ledger.authority_bump = ctx.bumps.vault_token_authority;
    Ok(())
}

#[derive(Accounts)]
pub struct RegisterVaultTokenLedger<'info> {
    // 省略

    /// CHECK: This is a PDA used as token authority, derived from seeds
    #[account(
        seeds = [b"vault_token_account", mint_account.key().as_ref()],
        bump
    )]
    pub vault_token_authority: UncheckedAccount<'info>, // 并没有分配内存

    pub mint_account: Account<'info, Mint>,

    #[account(
        init,
        payer = user,
        token::mint = mint_account,
        token::authority = vault_token_authority
        // use vault_token_ledger as authority, so user can withdraw without other authorities
    )]
    pub vault_token_account: Account<'info, TokenAccount>,
    // 省略
}
```

### 2. 程序签名的提现实现

```rust
// 来源：programs/rust-dex/src/instructions/withdraw.rs
pub fn withdraw_impl(ctx: Context<Withdraw>, _mint_account: Pubkey, amount: u64) -> Result<()> {
    msg!("Withdraw amount: {}", amount);

    // 第一步：余额验证（业务逻辑检查）
    let user_balance = ctx.accounts.user_token_ledger.available_balance;
    if user_balance < amount {
        return Err(ErrorCode::InsufficientBalance.into());
    }

    // 第二步：构造 PDA 签名种子
    let signer_seeds: &[&[&[u8]]] = &[market_seeds!(ctx.accounts.vault_token_ledger, _mint_account)];

    // 第三步：构造跨程序调用（CPI）
    let cpi_accounts = anchor_spl::token::Transfer {
        from: ctx.accounts.vault_token_account.to_account_info(), // 金库代币账户
        to: ctx.accounts.user_token_account.to_account_info(),    // 用户代币账户
        authority: ctx.accounts.vault_token_authority.to_account_info(), // PDA 权限账户
    };
    let cpi_program = ctx.accounts.token_program.to_account_info();

    // 第四步：执行带签名的跨程序调用
    let cpi_ctx = CpiContext::new_with_signer(
        cpi_program,
        cpi_accounts,
        signer_seeds // 关键：提供 PDA 签名种子
    );
    anchor_spl::token::transfer(cpi_ctx, amount)?;
    Ok(())
}
```

程序签名的关键机制：程序使用预定义的种子重构 PDA 地址，Solana 运行时验证种子正确性后代表程序生成有效签名。只有拥有正确种子的程序才能代表 PDA 执行转账。

### 3. 多重安全验证

```rust
// 来源：programs/rust-dex/src/instructions/withdraw.rs
#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(
        mut,
        seeds = [VAULT_TOKEN_LEDGER_SEED, _mint_account.key().as_ref()],
        bump = vault_token_ledger.bump,
        has_one = vault_token_account // 验证金库账户匹配
    )]
    pub vault_token_ledger: Account<'info, VaultTokenLedgerAccount>,

    /// CHECK: PDA 权限账户，通过种子验证
    #[account(
        seeds = [b"vault_token_account", _mint_account.key().as_ref()],
        bump = vault_token_ledger.authority_bump // 验证 bump 正确性
    )]
    pub vault_token_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [INDIVIDUAL_TOKEN_LEDGER_SEED, _mint_account.key().as_ref(), user.key().as_ref()],
        bump = user_token_ledger.bump,
        has_one = user_token_account // 验证用户账户匹配
    )]
    pub user_token_ledger: Account<'info, IndividualTokenLedgerAccount>,

    #[account(mut)]
    pub user: Signer<'info>, // 用户必须签名
}
```

这种设计实现了四重安全保障：用户身份验证、余额验证、账户验证和 PDA 权限控制。

这种去中心化的提现机制完美解决了"谁来管理资金"的信任问题，用户既保持了对资金的完全控制，又享受了 DEX 交易的便利性。

从下一章开始，我们开始实现真正的订单簿，以及相应的撮合引擎。
