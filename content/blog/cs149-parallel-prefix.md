---
title: "Stanford CS149（并行计算）脚注：并行化的前缀和算法"
date: 2025-06-01
tags: [课程笔记, 并行计算]
author: "杨翌"
aliases: ["blog/Stanford-CS149并行计算脚注-并行化的前缀和算法"]
---

 距离上次更新已经过去一年了，那年暑假刚刚上岸学了些有意思但没啥用的东西，记了些笔记。今年国庆又学了点没用的东西：斯坦福的CS149并行计算，终于又找到一些更新的素材。

在CS149的第三次作业中提到一个我没学过的并行版的前缀和算法：

```c
void exclusive_scan_iterative(int* start, int* end, int* output) {

    int N = end - start;
    memmove(output, start, N*sizeof(int));
    
    // upsweep phase
    for (int two_d = 1; two_d <= N/2; two_d*=2) {
        int two_dplus1 = 2*two_d;
        parallel_for (int i = 0; i < N; i += two_dplus1) {
            output[i+two_dplus1-1] += output[i+two_d-1];
        }
    }

    output[N-1] = 0;

    // downsweep phase
    for (int two_d = N/2; two_d >= 1; two_d /= 2) {
        int two_dplus1 = 2*two_d;
        parallel_for (int i = 0; i < N; i += two_dplus1) {
            int t = output[i+two_d-1];
            output[i+two_d-1] = output[i+two_dplus1-1];
            output[i+two_dplus1-1] += t;
        }
    }
}
```

并行前缀和属（也称Blelloch扫描算法）于并行编程中的一个经典范式（模板）之一（参考[CUDA编程手册](https://github.com/apachecn/apachecn-c-cpp-zh/blob/master/docs/learn-cuda-prog/07.md)）。所以如何理解这一算法的原理呢？

**这一算法本质上是一种多层归并算法。** 我们观察这个例子：

```
1 2 3 4 5 6 7 8
```

先将其分为两半分别求前缀和

```
(1 2 3 4) (5 6 7 8)
=> (1 3 6 10) (5 11 18 26)
```

因为第一组最后一个元素现在就是第一组的总和，所以第二组中的元素都加上第一组的最后一个元素，就得到了真正的前缀和。

也就是说这显示了前缀和算法的问题划分、结果合并的方法。Blelloch扫描算法就是从每两个为一组来划分开始，将大问题分解为多个小问题来解决。

算法分为两部分：上扫和下扫。上扫如下，目的是构建一个二叉树。这个二叉树中父节点是其两个子节点的和。具体在数组中，设 `a[n-1]` 为某子树的左节点，则 `a[2n-1]` 为其父节点，即 `a[n-1]` 和其右兄弟节点的和。上扫实际是自下而上构建了这个二叉树：第一次迭代对数组 `a` 中的每个 `a[n-1]` （`1 <= n < a.length`）两两求和得到第二层的节点，第二次迭代则对每个 `a[2n-1]` 两两求和得到第三层，以此类推，直到只有一个节点。

![](../assets/Pasted-image-20241004110832.png)

在得到上图这棵树之后，下扫即自上而下的归并操作。此时，图中每个节点都是其子树的和。将根节点赋值为零（`a[N-1] = 0`）之后，它可以表示其子树（其实就是整个树）之前左兄弟子树所有元素的和（没有别的元素了，所以就是0了），也就是 Level 4 的前缀和。那么问题转化为：已知 Level n 是前缀和，如何将 level n-1 也变成前缀和。

由于我们构建的是二叉树，所以只需要考虑已知 Level n 中的每个节点，如何确定其两个子节点的问题。我们的目标是让 Level n-1 的每个节点都表示其左兄弟节点及其左侧的所有节点的和。父节点（设为 `a[i+2m-1]`）表示该子树左侧的总和，因此左子节点（`a[i+m-1]`）应该继承父节点的值，而右子节的左侧除了父节点的左侧，还包括其左兄弟节点，所以其值为父节点的值加左兄弟节点。