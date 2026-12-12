---
title: "【CS 285 DRL Homework 2】Policy Gradients 策略优化"
date: 2023-05-01
tags: [课程笔记, 强化学习]
author: "杨翌"
aliases: ["blog/CS-285-DRL-Homework-2Policy-Gradients-策略优化"]
---

# 策略优化

首先，优化目标是什么？

不论是 基于函数映射的 Deterministic 还是基于概率的 Stochastic Policy，都可以统一化到基于概率的策略函数。如此有一条有限决策过程的概率是：

$$
p_{\theta}\left(\mathbf{s}_{1}, \mathbf{a}_{1}, \ldots, \mathbf{s}_{T}, \mathbf{a}_{T}\right)=p\left(\mathbf{s}_{1}\right) \prod_{t=1}^{T} \pi_{\theta}\left(\mathbf{a}_{t} \mid \mathbf{s}_{t}\right) p\left(\mathbf{s}_{t+1} \mid \mathbf{s}_{t}, \mathbf{a}_{t}\right)\tag{1.1}
$$

（为什么上式可以代表一个路径的概率？）因为基于概率的策略函数假设只考虑最近的观测值。所以有下式。将（1.2）带入（1.1），并将条件概率展开约分后，（1.1）右边就等于左边了。

$$
\pi_{\theta}(a_t|s_t)=\pi_{\theta}(a_t|s_t,a_{t-1},s_{t-1},\cdots,a_1,s_1)\tag{1.2}
$$

前面有了概率，则目标就是，找到使得 收益期望 最大的模型参数 $\theta$ ：

$$
\theta^{\star}=J(\theta)=\arg \max _{\theta} E_{\tau \sim p_{\theta}(\tau)}\left[\sum_{t} r\left(\mathbf{s}_{t}, \mathbf{a}_{t}\right)\right]
$$

**注意，** 本课强调 策略优化 Policy Gradient 基本假设是 决策过程是有限的（episodic）。

> Lecturer：“如果希望拓展到无限决策过程（infinite horizon cases）需要使用 Value Function。”

进一步假设 $p_{\theta}(\tau)$ 是 可微的。

$$
\nabla_{\theta} J(\theta)=E_{\tau \sim p_{\theta}(\tau)}\left[\sum_{t} r\left(\mathbf{s}_{t}, \mathbf{a}_{t}\right)\right]=\int \nabla_{\theta} p_{\theta}(\tau) r(\tau) d \tau
$$

又由：

$$
p_{\theta}(\tau) \nabla_{\theta} \log p_{\theta}(\tau)=p_{\theta}(\tau) \frac{\nabla_{\theta} p_{\theta}(\tau)}{p_{\theta}(\tau)}=\nabla_{\theta} p_{\theta}(\tau)
$$

带入得：

$$
\nabla_{\theta} J(\theta) = \int \nabla_{\theta} p_{\theta}(\tau) r(\tau) d\tau   =\int p_{\theta}(\tau) \nabla_{\theta} \log p_{\theta}(\tau) r(\tau) d \tau=E_{\tau \sim p_{\theta}(\tau)}\left[\nabla_{\theta} \log p_{\theta}(\tau) r(\tau)\right]\tag{1.3}
$$

将（1.1）带入（1.3），对 $\theta$ 求梯度消去与 $\theta$ 无项，在使用蒙特卡洛采样，使用采样均值近似期望，

$$
E_{\tau \sim p_{\theta}(\tau)}\left[\nabla_{\theta} \log p_{\theta}(\tau) r(\tau)\right]=E_{\tau \sim p_{\theta}(\tau)}\left[\left(\sum_{t=1}^{T} \nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{t} \mid \mathbf{s}_{t}\right)\right)\left(\sum_{t=1}^{T} r\left(\mathbf{s}_{t}, \mathbf{a}_{t}\right)\right)\right]\approx \frac{1}{N} \sum_{i=1}^{N}\left(\sum_{t=1}^{T} \nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)\right)\left(\sum_{t=1}^{T} r\left(\mathbf{s}_{i, t}, \mathbf{a}_{i, t}\right)\right)
$$

这就是 1990 年提出的 REINFORCE 算法。

# 如何理解 Policy Gradient

形象但没什么用的例子：

## 策略梯度有什么缺点

这里举出一个例子。

当同时存在 正收益样本 和 负样本收益 样本时，Policy Gradient 会增加 正样本的概率，减少 负样本的概率。

![](../assets/Pasted-image-20230107212246.png)

但是，在 MDP（马尔可夫决策过程中）对所有 奖励（Reward）同时加一个常量，策略应该是不变的。

如下，当同时加一个常量，倘若加入常量后最左边的路径收益正好为0，那这条路径干脆被省略掉了。

![](../assets/Pasted-image-20230107213211.png)

这是由于，在有限决策（finite）时，采样是很随机的，但数据的噪音波动，可能对优化产生相反的影响。
（如果是 无限决策，由假设马尔可夫转移一定收敛，最终的 state-action 收益期望一定趋于稳定。）

# 如何降低 Variance

上节说到，策略优化的缺点就是 High Variance。

说穿了，所谓的 Variance 就是 如下的标准差：

$$
D\left(\frac{1}{N} \sum_{i=1}^{N} \sum_{t=1}^{T} \nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)r_{i,t}\right)=\frac{1}{N^2}\sum_{i=1}^{N} \sum_{t=1}^{T} r^2_{i,t}D\left(\nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)\right)
$$
REINFORCE 中 $r_{i,t}=\left(\sum_{t=1}^{T} r\left(\mathbf{s}_{i, t}, \mathbf{a}_{i, t}\right)\right)$，减小 Variance 就是减少因式 $r_{i,t}$ 的绝对值大小

## 思路一：因果律（Reward-to-go）

因果律（casuality）：时刻 t 的行为，不会对 t 之前的事物产生影响。t 之前的收益，就不应该加在 t 做出的决策之上了。

$$
\nabla_{\theta} J(\theta) \approx \frac{1}{N} \sum_{i=1}^{N} \sum_{t=1}^{T} \nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)\left(\sum_{t^{\prime}=t}^{T} r\left(\mathbf{s}_{i, t^{\prime}}, \mathbf{a}_{i, t^{\prime}}\right)\right)
$$

## 思路二：时间衰减（Discounting）

给 reward 加一个基于时间的衰减系数。

$$\nabla_{\theta} J(\theta) \approx \frac{1}{N} \sum_{i=1}^{N}\left(\sum_{t=0}^{T-1} \nabla_{\theta} \log \pi_{\theta}\left(a_{i t} \mid s_{i t}\right)\right)\left(\sum_{t^{\prime}=0}^{T-1} \gamma^{t^{\prime}-1} r\left(s_{i t^{\prime}}, a_{i t^{\prime}}\right)\right)$$

结合了Casuality 的形式：
$$\nabla_{\theta} J(\theta) \approx \frac{1}{N} \sum_{i=1}^{N} \sum_{t=0}^{T-1} \nabla_{\theta} \log \pi_{\theta}\left(a_{i t} \mid s_{i t}\right)\left(\sum_{t^{\prime}=t}^{T-1} \gamma^{t^{\prime}-t} r\left(s_{i t^{\prime}}, a_{i t^{\prime}}\right)\right)$$

## 思路三：Baseline

证明 baseline 不造成 bias

$$E\left[\nabla_{\theta} \log p_{\theta}(\tau) b\right]=\int p_{\theta}(\tau) \nabla_{\theta} \log p_{\theta}(\tau) b d \tau=\int \nabla_{\theta} p_{\theta}(\tau) b d \tau=b \nabla_{\theta} \int p_{\theta}(\tau) d \tau=b \nabla_{\theta} 1=0$$

一般使用 收益均值。不是最好的 baseline 但可以用。

**求理论最优 baseline 的方法**：将 Variance 看作关于 baseline 的函数（可证明是二次函数），求导求极值即可。

![](../assets/Pasted-image-20230107224206.png)

最终的最优 baseline 是收益关于 策略梯度 的加权期望。

而 次优的 **收益==采样==均值** 本质是近似 $r(\tau)$ 关于 $p(\tau)$ 的期望


# Off-Policy 策略梯度优化

REINFORCE 算法及衍生的上述算法，都是 On-policy 的

若要实现 Off-policy 就要实现，以旧策略的概率分布收集的数据，能够用来计算新策略的收益均值。

## 桥梁：Importance Sampling 及其优化

Importance Sampling 就是用来作这种 分布迁移的。下面一张引入了 Important Sampling。

![](../assets/Pasted-image-20230107225757.png)

（为什么考虑 因果律（Casuality） 之后 得到下面的式子？）

$$E_{\tau \sim p_{\theta}(\tau)}\left[\sum_{t=1}^{T} \nabla_{\theta^{\prime}} \log \pi_{\theta^{\prime}}\left(\mathbf{a}_{t} \mid \mathbf{s}_{t}\right)\left(\prod_{t^{\prime}=1}^{t} \frac{\pi_{\theta^{\prime}}\left(\mathbf{a}_{t^{\prime}} \mid \mathbf{s}_{t^{\prime}}\right)}{\pi_{\theta}\left(\mathbf{a}_{t^{\prime}} \mid \mathbf{s}_{t^{\prime}}\right)}\right)\left(\sum_{t^{\prime}=t}^{T} r\left(\mathbf{s}_{t^{\prime}}, \mathbf{a}_{t^{\prime}}\right)\left(\prod_{t^{\prime \prime}=t}^{t^{\prime}} \frac{\pi_{\theta^{\prime}}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}{\pi_{\theta}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}\right)\right)\right]$$

他本来应该写成：（乘进去）

$$E_{\tau \sim p_{\theta}(\tau)}\left[\sum_{t=1}^{T} \nabla_{\theta^{\prime}} \log \pi_{\theta^{\prime}}\left(\mathbf{a}_{t} \mid \mathbf{s}_{t}\right)\left(\sum_{t^{\prime}=t}^{T} r\left(\mathbf{s}_{t^{\prime}}, \mathbf{a}_{t^{\prime}}\right)\left(\prod_{t^{\prime \prime}=1}^{t^{\prime}} \frac{\pi_{\theta^{\prime}}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}{\pi_{\theta}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}\right)\right)\right]$$
可以将
$$r_{IS}\left(\mathbf{s}_{t^{\prime}}, \mathbf{a}_{t^{\prime}}\right)=r\left(\mathbf{s}_{t^{\prime}}, \mathbf{a}_{t^{\prime}}\right)\left(\prod_{t^{\prime \prime}=1}^{t^{\prime}} \frac{\pi_{\theta^{\prime}}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}{\pi_{\theta}\left(\mathbf{a}_{t^{\prime \prime}} \mid \mathbf{s}_{t^{\prime \prime}}\right)}\right)$$
看作一个整体。

下面这张 #未解之谜 

![](../assets/Pasted-image-20230107234122.png)

下面这张 $\left(\prod_{t^{\prime}=1}^{t} \frac{\pi_{\theta^{\prime}}\left(\mathbf{a}_{t^{\prime}} \mid \mathbf{s}_{t^{\prime}}\right)}{\pi_{\theta}\left(\mathbf{a}_{t^{\prime}} \mid \mathbf{s}_{t^{\prime}}\right)}\right)$ 连乘项 是 决策步数 T 的指数级，严重加大了 Variance。

![](../assets/Pasted-image-20230108103257.png)

==（下面这张，如何理解？）== #未解之谜

![](../assets/Pasted-image-20230108000303.png)

这里埋下了一个祸根：新的 Policy 必须与 旧的 Policy 分布相近。

# 实现 Policy Gradient 

## 如何理解 Maximu Likelihood 是交叉熵优化（个人理解）

模仿学习中的目标函数是 Maximum Likelihood （ML）。已经知道，这本质上是 极大似然估计。

$$\nabla_{\theta} J_{\mathrm{ML}}(\theta) \approx \frac{1}{N} \sum_{i=1}^{N} \sum_{t=1}^{T} \nabla_{\theta} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)\quad J_{\mathrm{ML}}(\theta) \approx \frac{1}{N} \sum_{i=1}^{N} \sum_{t=1}^{T} \log \pi_{\theta}\left(\mathbf{a}_{i, t} \mid \mathbf{s}_{i, t}\right)$$

但本质上也是 （负的）交叉熵：最大化 $E_{(a|s)\sim \pi}(\pi^{\prime}(a|s))$ 。

所以交叉熵和极大似然估计本质上是等价的。

## 如何实现 Policy-gradient

就是加权的 Maximum Likelihood 。权值是 Q value（t 时刻之后的收益和（的期望））。

当然这是从结果推原理，不是策略梯度的本质。

# 前沿策略梯度优化：Natural Gradient Descent

## 解决的什么问题

迷思：NGD 解决的并不是 防止“新策略跟就策略差距太大”。实际上通过原始方法限制 模型参数 $\theta$  的 learning rate 就能限制（一阶梯度下降的步长）。

真正的问题：单纯的 **梯度向量模长** 的限制 实际上是对所有分量一视同仁，对所有参数分量并不公平。有的参数的增减 对目标函数值影响更大，有些影响更小。影响大的 优化步长应该相对更小。

如下右图的例子，策略函数有 k θ 两个参数，单纯的通过 欧式范数 限制，梯度下降的向量 严格的垂直于等高线。

（优化方向不能笔直的朝着优化目标快速前进，并在靠近目标时减速，这是一个经典的问题，在任何凸优化（？）问题中都会遇到。老师提到在数值分析中，可能使用 Preconditioner 解决这个问题？）

（什么是 Preconditioner？）

![](../assets/Pasted-image-20230108130400.png)

## 如何实现 NGD

下面是 自然梯度下降。

自然梯度：约束分布本身的差距 $\implies$ 用交叉熵实现  $\implies$ 交叉熵的近似
$\implies$ 费舍尔信息矩阵（交叉熵的二阶泰勒展开） $\implies$ 费舍尔矩阵的抽样近似
$\implies$ 解出使用 费舍尔矩阵表示梯度值

![](../assets/Pasted-image-20230108132942.png)

![](../assets/Pasted-image-20230108133755.png)