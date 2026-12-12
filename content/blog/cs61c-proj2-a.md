---
title: "【CS61C Proj2】RISC-V 实现手写数字分类 Part A"
date: 2023-04-25
tags: [CS61C, RISC-V]
cover: "../assets/covers/CS61C-Proj2-RISC-V实现手写数字分类Part-A.jpg"
author: "杨翌"
aliases: ["blog/CS61C-Proj2-RISC-V实现手写数字分类Part-A"]
---

![](../assets/covers/CS61C-Proj2-RISC-V实现手写数字分类Part-A.jpg)

这是cs61c计算机组成原理的project2，重点在risc-v的编写。

汇编语言是所有语言的底座，是对硬件的统一接口。这个项目主要是了解 控制流、过程调用、数组寻址的最底层实现，以及系统调用的本质等。

<a href="https://cs61c.org/sp23/projects/proj2/" class="wrap external" target="_blank" rel="nofollow noreferrer">Project 2 | CS 61C Spring 2023</a>

## 够用就行的 RISC-V 概念

### 多文件开发

使用 `.global` 暴漏本文件内的 label，使用 `.import` 引入其他文件，这样就能使用其他文件用 `.global` 暴漏的 label 了。

label 实际上就是人为标记的一个地址，汇编后 label 会被替换为相应的地址。一般来说 “过程调用” 通过跳转到指定的 Label 来实现。

### 段（segment）声明

这里的段是编译原理的概念。通过 `.text` `.data` 等指令说明接下来的汇编代码属于 text 或 data 段。

> `.text`：表示接下来的代码应该被放在文本段中，这部分程序包含可执行的指令。 `.data`：表示接下来的数据应该被放在数据段中，通常包含已初始化的全局和静态变量。 `.bss`：表示接下来的未初始化数据将被放置在 bss 段中，通常用于静态变量，这些变量被初始化为零。 `.rodata`：表示接下来的只读数据将被放置在只读数据段中，通常用于只读变量和常量字符串。 `.section`：允许指定一个自定义节名称，可用于各种目的，如定义变量、分配内存或指定内联汇编。

**必须在对应的段写对应的代码**。比如在 lab3 的 `ex4_discrete_fn.s` 中，如果在 text 段声明静态数组（如下），该数组因为不是代码所以会被忽略，同时无法通过 label 访问该数组。当然这可能与汇编器实现有关。

<div class="highlight">

``` text
## lab03/ex4_discrete_fn.s 中的瞎尝试

.globl f # this allows other files to find the function f

# f takes in two arguments:
# a0 is the value we want to evaluate f at
# a1 is the address of the "output" array (defined above).
# The return value should be stored in a0
f:
    # Your code here
    addi t0, a0, 3  # Now, t0 is the index. t0 = a0 + 3
out: .word   7, 62, 18, -39, 20, 43, 6
    slli t0, t0, 2  # `slli` is Shift Left Logical Immediate. t0 = t0 * 4
    la t2 out
    add t1, t0, t2  
    lw a0, 0(t1)

    # This is how you return from a function. You'll learn more about this later.
    # This should be the last line in your program.
    jr ra
```

</div>

汇编结果：（可见 `.word` 一行被忽略了）

<figure data-size="normal">
<img src="https://picx.zhimg.com/v2-6059225c32a6941cbf6cd5b7957a2ccd_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb lazy" data-caption="" data-size="normal" data-rawwidth="1136" data-rawheight="515" data-original="https://pica.zhimg.com/v2-6059225c32a6941cbf6cd5b7957a2ccd_r.jpg?source=d16d100b" data-actualsrc="https://picx.zhimg.com/v2-6059225c32a6941cbf6cd5b7957a2ccd_720w.jpg?source=d16d100b" width="1136" />
</figure>

运行 `sp23-lab/lab03/ex4_discrete_fn_tester.s` 结果如下。仅仅是 `.word` 被忽略了，out 取到了正确的值。如果挨个换算为 16 进制的话，下面得出的结果实际是指令机器码。

<div class="highlight">

``` text
f(-3) should be 6, and it is: 2265747
f(-2) should be 61, and it is: 919
f(-1) should be 17, and it is: -3964013
f(0) should be -38, and it is: 7504691
f(1) should be 19, and it is: 206083
f(2) should be 42, and it is: 32871
f(3) should be 5, and it is: 0
```

</div>

### 调用惯例（calling conventions）

Callee-saved registers（preserved registers）：`s0~s11` 和 `sp` 。由被调用者保证不会更改。可理解为，**被调用过程中对 `s0~s11` 和 `sp` 的修改，是对 调用者 透明的**。

Caller-saved registers（non-preserved registers）：`a0~a7` 、 `t0~t6` 和 `ra` 。被调用过程不会保证其不变。因此 **Caller 在过程调 Callee 用后不能信任任何 non-preserved registers**，而需要在调用前预先保存。

如何保存呢？压入栈中。需要再次使用时再取出。另外，从“信任”的角度出发思考，只需要按需保存：保存将要更改的 callee-saved 和 之后将要使用的 caller-saved。

**易错：** 保存之后一定要记得恢复，比如：

<div class="highlight">

``` text
relu:
    addi sp, sp, -4
    sw ra, 0(sp)     # 入栈保存

    # 省略

    jal abs

    # 省略

    lw ra 0(sp)      # 出栈恢复
    addi sp, sp, 4
    jr ra
```

</div>

`jal` 表示跳转到 abs 并将下一条指令地址存入 `ra` 。如果不恢复，代码将在 `jal abs` 和 `jr ra` 之间循环。

### RISC-V 指令

建议使用 <a href="https://you.com/" class="wrap external" target="_blank" rel="nofollow noreferrer">https://you.com</a> 中的 基于 ChatGPT 的搜索 xx in risc-v

------------------------------------------------------------------------

下面写一些自认为比较合理的思路：

## ReLU & argmax

### 断言式的错误处理

断言是一种防御式编程的一种方法。在使用参数前提前检查，如果不符合断言则直接退出。同时，这样也保证执行下面代码时，参数是符合断言规则的。

在 risc-v 中我尝试实现了一个类似的（ `dot.s` 中）：

<div class="highlight">

``` text
dot:
    ble a2, zero, invalid_length_error
    ble a3, zero, invalid_stride_error
    ble a4, zero, invalid_stride_error
    # 省略函数体
    jr ra

invalid_length_error:
    li a0 36
    j exit

invalid_stride_error:
    li a0, 37
    j exit
```

</div>

错误输入判断一定会落实到 值的比较（ `blt/ble/bge/bgt/beq/bne` ），然后跳转到相应的错误处理过程，程序直接退出即可。目前看来这样写的好处有这几个：

- 错误处理过程可以复用
- 将处理过程提出，避免程序主体冗长。
- 断言的好处：将错误输入阻挡在断言之前，断言之后的代码可以绝对信任输入。

### 循环

在 C/Java 等语言中，几乎所有循环都可以通过 **仔细编写 for 循环** 来替换，从而避免大部分的 break 等不整齐的写法。而且 for 循环也适合这里的遍历需求。

这里的写法是对 for-loop 执行过程的翻译：

<div class="highlight">

``` text
relu:
    ble a1, zero, invalid_length_error

    mv t0, zero        # t0: idx for iteration. 0 <= t0 < a1
loop_start:
    bge t0, a1, loop_end    
    # 省略循环体

loop_continue:
    addi t0, t0, 1
    j loop_start
loop_end:
    jr ra

invalid_length_error:
    li a0 36
    j exit
```

</div>

### 访问数组元素

这里数组就是狭义的、使用顺序存储结构、在整片内存上的列表。使用相对寻址访问。

我们一般已知数组起始地址、数据类型 和 下标（index）。所以计算偏移量即可。一般来说，数据大小都是 2 的 n 次幂，使用移位操作替换乘法。

如，`t0` 是下标，`a0` 是数组首地址，数据类型是 32-bit 整数。

<div class="highlight">

``` text
# Get the pointer
    slli t2, t0, 2
    add t2, t2, a0          # t2: the pointer of arr[t0]
    # Load number from memory
    lw t1 0(t2)             # t1: value of arr[t0]
    bge t1, zero, loop_continue
    sw x0 0(t2)
loop_continue:
```

</div>

## dot

当然数组访问也不必拘泥于 通过 index 算偏移量。可以直接递增偏移量

<div class="highlight">

``` text
dot:
    # 省略输入错误检查
    mv t0, zero     # loop counter. a2 times to maximum
    mv t1, a0       # pointer of arr0
    mv t2, a1       # pointer of arr1
    mv t5, zero     # final resault
    slli a3, a3, 2
    slli a4, a4, 2
loop_start:
    bge t0, a2, loop_end

    lw t3, 0(t1)
    lw t4, 0(t2)

    mul t4, t3, t4
    add t5, t5, t4

    addi t0, t0, 1
    add t1, t1, a3
    add t2, t2, a4
    j loop_start
loop_end:
    mv a0, t5
    jr ra
```

</div>

## 矩阵点乘 matmul

原理是使用 dot 实现罢了。

下面我们假设

<img src="https://www.zhihu.com/equation?tex=+%5Cbegin%7Balign%7D+D_%7Bm%5Ctimes+n%7D%26%3DA_%7Bm%5Ctimes+s%7D%5Ccdot+B_%7Bs%5Ctimes+n%7D+%5C%5C+d_%7Bi%2C+j%7D+%26%3D+%5Csum%5E%7Bs-1%7D_%7Bk%3D0%7Da_%7Bi%2Ck%7D%5Ccdot+b_%7Bk%2C+j%7D+%5Cend%7Balign%7D+" data-eeimg="1" alt=" \begin{align} D_{m\times n}&amp;=A_{m\times s}\cdot B_{s\times n} \\ d_{i, j} &amp;= \sum^{s-1}_{k=0}a_{i,k}\cdot b_{k, j} \end{align} " />

假设 row-major 顺序存储的矩阵 A, B, D 首地址为 <img src="https://www.zhihu.com/equation?tex=P%28a_%7B0%2C0%7D%29%2CP%28b_%7B0%2C0%7D%29%2CP%28d_%7B0%2C0%7D%29" data-eeimg="1" alt="P(a_{0,0}),P(b_{0,0}),P(d_{0,0})" />

### 双层 for-loop

<div class="highlight">

``` text
matmul:
    addi sp, sp, -4
    sw ra, 0(sp)
    # 省略输入检查

    # Given that: D[m*n] = M0[m*s] * M1[s*n]
    mv t0, zero                 # t0: i; 0 <= i < m
outer_loop_start:
    bge t0, a1, outer_loop_end
    mv t1, zero                 # t1: j; 0 <= j < n
inner_loop_start:
    bge t1, a5, inner_loop_end
    # 省略循环体

    addi t1, t1, 1              # j++
    j inner_loop_start          
inner_loop_end:
    addi t0, t0, 1              # i++
    j outer_loop_start
outer_loop_end:

    lw ra 0(sp)
    addi sp, sp, 4
    jr ra
```

</div>

### 循环体：计算 <img src="https://www.zhihu.com/equation?tex=d_%7Bi%2Cj%7D" data-eeimg="1" alt="d_{i,j}" />

第一步，调用 dot。

<img src="https://www.zhihu.com/equation?tex=+%5Cbegin%7Balign%7D+StartOfArrA+%26%3D+P%28a_%7B0%2C0%7D%29%2Bi%5Ctimes+s%5Ctimes+4Bytes+%5C%5C++StartOfArrB+%26%3D+P%28b_%7B0%2C0%7D%29%2Bj%5Ctimes+4Bytes+%5C%5C+StrideA+%26%3D+1+%5C%5C+StrideB+%26%3D+n+%5Cend%7Balign%7D+" data-eeimg="1" alt=" \begin{align} StartOfArrA &amp;= P(a_{0,0})+i\times s\times 4Bytes \\ StartOfArrB &amp;= P(b_{0,0})+j\times 4Bytes \\ StrideA &amp;= 1 \\ StrideB &amp;= n \end{align} " />

dot 的入参要求：

<div class="highlight">

``` text
# =======================================================
# FUNCTION: Dot product of 2 int arrays
# Arguments:
#   a0 (int*) is the pointer to the start of arr0
#   a1 (int*) is the pointer to the start of arr1
#   a2 (int)  is the number of elements to use
#   a3 (int)  is the stride of arr0
#   a4 (int)  is the stride of arr1
# Returns:
#   a0 (int)  is the dot product of arr0 and arr1
# =======================================================
```

</div>

因此，在准备 dot 的入参时：

<img src="https://www.zhihu.com/equation?tex=+%5Cbegin%7Balign%7D+a_%7B0%7D%5E%7B%5Cprime%7D+%26%3D+a_%7B0%7D%2Bt_%7B0%7D%2Aa_%7B2%7D%2A4+%5C%5C+%26+%3D+a_%7B0%7D%2Bt_%7B0%7D%2Aa_%7B4%7D%2A4+%5C%5C+a_%7B1%7D%5E%7B%5Cprime%7D+%26%3D+a_%7B3%7D%2Bt_%7B1%7D%2A4+%5C%5C+a_%7B2%7D%5E%7B%5Cprime%7D+%26%3D+a_%7B4%7D+%3D+a_%7B2%7D+%5C%5C+a_%7B3%7D%5E%7B%5Cprime%7D+%26%3D+1+%5C%5C+a_%7B4%7D%5E%7B%5Cprime%7D+%26%3D+a_%7B5%7D+%5Cend%7Balign%7D+" data-eeimg="1" alt=" \begin{align} a_{0}^{\prime} &amp;= a_{0}+t_{0}*a_{2}*4 \\ &amp; = a_{0}+t_{0}*a_{4}*4 \\ a_{1}^{\prime} &amp;= a_{3}+t_{1}*4 \\ a_{2}^{\prime} &amp;= a_{4} = a_{2} \\ a_{3}^{\prime} &amp;= 1 \\ a_{4}^{\prime} &amp;= a_{5} \end{align} " />

上述依赖关系实际上 **符合有向无环图** ，因此不需要额外的辅助寄存器， **按照拓扑排序求解**：

<div class="highlight">

``` text
    ## Now calculate d[t0][t1]
    jal preserve
    # a0 (int*) is the pointer to the start of arr0
    # a0 = arr0_base + i * s * 4B
    mul t2, t0, a2
    slli t2, t2, 2
    add a0, a0, t2
    # a1 (int*) is the pointer to the start of arr1
    # a1 = arr1_base + j * 4B
    slli t2, t1, 2
    add a1, a3, t2
    # a2 = s (int)  is the number of elements to use
    # a3 (int)  is the stride of arr0
    li a3, 1
    # a4 (int)  is the stride of arr1
    mv a4, a5
    jal dot
    mv t2, a0
    jal restore
```

</div>

同时注意 `jal restore` 和 `jal preserve` 分别通过 **两个单独定义的过程** 恢复和保存了后续使用的 caller-saved registers，保证符合 calling conventions（如下代码）。（PS：这种写法优先使用 caller-saved 寄存器来保存临时变量，在需要频繁调用函数时显得很麻烦，<a href="https://zhuanlan.zhihu.com/p/625763416" class="internal" target="_blank">在下一篇关于 Part B 的文章</a> 中使用优先使用 callee-saved registers。 ）

<div class="highlight">

``` ca65
preserve:
    addi sp, sp, -36
    sw a0, 0(sp)
    sw a1, 4(sp)
    sw a2, 8(sp)
    sw a3, 12(sp)
    sw a4, 16(sp)
    sw a5, 20(sp)
    sw a6, 24(sp)
    sw t0, 28(sp)
    sw t1, 32(sp)
    jr ra
restore:
    lw a0, 0(sp)
    lw a1, 4(sp)
    lw a2, 8(sp)
    lw a3, 12(sp)
    lw a4, 16(sp)
    lw a5, 20(sp)
    lw a6, 24(sp)
    lw t0, 28(sp)
    lw t1, 32(sp)
    addi sp, sp, 36
    jr ra
```

</div>

第二步，写入 <img src="https://www.zhihu.com/equation?tex=b_%7Bi%2Cj%7D" data-eeimg="1" alt="b_{i,j}" /> 。任意位置的 <img src="https://www.zhihu.com/equation?tex=d_%7Bi%2Cj%7D" data-eeimg="1" alt="d_{i,j}" /> 地址为：

<img src="https://www.zhihu.com/equation?tex=+%5Cbegin%7Balign%7D+d_%7Bi%2Cj%7D+%26%3D+P%28d_%7B0%2C0%7D%29+%2B+%28i%5Ctimes+m+%2B+j%29%5Ctimes+4Bytes++%5Cend%7Balign%7D+" data-eeimg="1" alt=" \begin{align} d_{i,j} &amp;= P(d_{0,0}) + (i\times m + j)\times 4Bytes \end{align} " />

<div class="highlight">

``` text
    ## Write down d[i, j]
    mul t3, t0, a5
    add t3, t3, t1
    slli t3, t3, 2
    add t3, t3, a6      # t3 = d_base + (i * n + j) * 4B
    sw t2, 0(t3)
```

</div>

---

> 本文首发于知乎：[原文链接](https://zhuanlan.zhihu.com/p/624870451)
