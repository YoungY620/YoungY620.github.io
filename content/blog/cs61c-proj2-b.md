---
title: "【CS61C Proj2】RISC-V 实现手写数字分类 Part B"
date: 2023-04-28
tags: [CS61C, RISC-V]
cover: "../assets/covers/CS61C-Proj2-RISC-V实现手写数字分类Part-B.jpg"
author: "杨翌"
aliases: ["blog/CS61C-Proj2-RISC-V实现手写数字分类Part-B"]
---

![](../assets/covers/CS61C-Proj2-RISC-V实现手写数字分类Part-B.jpg)

<a href="https://zhuanlan.zhihu.com/p/624870451" class="internal" target="_blank">上一篇关于 Part A 的文章</a> 总结了一些 RISC-V 开发的概念、实现了一个神经网络的前向传播需要的 矩阵乘法。但上一篇中关于 calling convention 的写法我认为不太合适，可能要让常写 RISC-V 的大佬笑话了。

上一篇中，我在保存临时变量时，优先使用的是 caller-saved registers。这使得每一次调用其他过程，就需要仔细考虑需要保存哪些寄存器。而到了 Part B，需要调用多个函数，这种方法就显得很蠢。

**应当优先使用 callee-saved registers 来保存之后会用到的临时变量。**这样只需要在函数开头和结尾 保存和恢复用到的 saved registers （`s0~s11`等）。这样还减少了大量的读写内存的次数。

在课程中<a href="https://drive.google.com/file/d/1SbQxwj-2lWnu3u6JwqLz2qVmrCkW6fck/view" class="wrap external" target="_blank" rel="nofollow noreferrer">讲述 Calling Convension 时</a>，展示的例子就是以这个思路来写的：

<figure data-size="normal">
<img src="https://picx.zhimg.com/v2-d7b7bea9ba15ec67b086a19e1d69a3ec_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb lazy" data-caption="" data-size="normal" data-rawwidth="1204" data-rawheight="693" data-original="https://picx.zhimg.com/v2-d7b7bea9ba15ec67b086a19e1d69a3ec_r.jpg?source=d16d100b" data-actualsrc="https://picx.zhimg.com/v2-d7b7bea9ba15ec67b086a19e1d69a3ec_720w.jpg?source=d16d100b" width="1204" />
</figure>

贴段代码。这是最后 Part B 任务的全部代码，使用了之前定义的所有函数，最终实现了前向传播。一定还有其他蹩脚的地方，还请大佬果断拍砖别让俺蒙在鼓里。

## Classify

<div class="highlight">

``` bash
# =====================================
# COMMAND LINE ARGUMENTS
# =====================================
# Args:
#   a0 (int)        argc
#   a1 (char**)     argv
#   a1[1] (char*)   pointer to the filepath string of m0
#   a1[2] (char*)   pointer to the filepath string of m1
#   a1[3] (char*)   pointer to the filepath string of input matrix
#   a1[4] (char*)   pointer to the filepath string of output file
#   a2 (int)        silent mode, if this is 1, you should not print
#                   anything. Otherwise, you should print the
#                   classification and a newline.
# Returns:
#   a0 (int)        Classification
# Exceptions:
#   - If there are an incorrect number of command line args,
#     this function terminates the program with exit code 31
#   - If malloc fails, this function terminates the program with exit code 26
#
# Usage:
#   main.s <M0_PATH> <M1_PATH> <INPUT_PATH> <OUTPUT_PATH>
classify:
    ebreak
    addi sp, sp, -32
    sw ra, 0(sp)
    sw s1, 4(sp)
    sw s2, 8(sp)
    sw s3, 12(sp)
    sw s4, 16(sp)
    sw s5, 20(sp)
    sw s6, 24(sp)
    sw sp, 28(sp)

    li t0, 5
    bne t0, a0, incorrect_num_of_args

    mv s1, a1               # s1: args
    mv s2, a2               # s2: silent or not
    # Read pretrained m0
    addi sp, sp, -24
    lw a0, 4(s1)
    mv a1, sp
    addi a2, sp, 4
    jal read_matrix
    mv s3, a0               # s3: pointer of m0

    # Read pretrained m1
    lw a0, 8(s1)
    addi a1, sp, 8
    addi a2, sp, 12
    jal read_matrix
    mv s4, a0               # s4: pointer of m1

    # Read input matrix
    lw a0, 12(s1)
    addi a1, sp, 16
    addi a2, sp, 20
    jal read_matrix
    mv s5, a0               # s5: pointer of input
    
    # allocate mem for h
    lw t0, 0(sp)
    lw t1, 20(sp)
    mul a0, t0, t1
    slli a0, a0, 2
    jal malloc
    beq a0, zero, malloc_error
    mv s6, a0               # s6: pointer of h
    
    # Compute h = matmul(m0, input)
    mv a0, s3
    lw a1, 0(sp)
    lw a2, 4(sp)
    mv a3, s5
    lw a4, 16(sp)
    lw a5, 20(sp)
    mv a6, s6
    jal matmul
    
    # free space of m0, input
    mv a0, s3               # now s3 points to nonsense
    jal free
    mv a0, s5
    jal free                # now s5 points to nonsense, and s1/2/4/6 is still occupied
    
    # Compute h = relu(h)
    mv a0, s6
    lw t0, 0(sp)
    lw t1, 20(sp)
    mul a1, t0, t1
    ebreak
    jal relu

    # allocate mem for o
    lw t0, 8(sp)
    lw t1, 20(sp)
    mul a0, t0, t1
    slli a0, a0, 2
    jal malloc
    beq a0, zero, malloc_error
    mv s3, a0               # now, s3 is the pointer of o 

    # Compute o = matmul(m1, h)
    mv a0, s4
    lw a1, 8(sp)
    lw a2, 12(sp)
    mv a3, s6
    lw a4, 0(sp)
    lw a5, 20(sp)
    mv a6, s3
    jal matmul

    # free m1 and h
    mv a0, s4
    jal free
    mv a0, s6
    jal free                # Now s1/2/3 are occupied

    # Write output matrix o
    lw a0, 16(s1)
    mv a1, s3
    lw a2, 8(sp)
    lw a3, 20(sp)
    jal write_matrix

    # Compute and return argmax(o)
    mv a0, s3
    lw t0, 8(sp)
    lw t1, 20(sp)
    mul a1, t0, t1
    jal argmax
    mv s4, a0               # now s4 is argmax(o)

    # free o
    mv a0, s3
    jal free                # now s1/2/4 are occupied.

    # If enabled, print argmax(o) and newline
    bne s2, zero, skip_print
    mv a0, s4
    jal print_int
    li a0, '\n'
    jal print_char
skip_print:

    mv a0, s4
    addi sp, sp, 24

    lw ra, 0(sp)
    lw s1, 4(sp)
    lw s2, 8(sp)
    lw s3, 12(sp)
    lw s4, 16(sp)
    lw s5, 20(sp)
    lw s6, 24(sp)
    lw sp, 28(sp)
    addi sp, sp, 32
    jr ra

# ==================================================
# error handlers
# ==================================================
incorrect_num_of_args:
    li a0, 31
    j exit
malloc_error:
    li a0, 26
    j exit
```

</div>

## read_matrix

<div class="highlight">

``` bash
# ==============================================================================
# FUNCTION: Allocates memory and reads in a binary file as a matrix of integers
#
# FILE FORMAT:
#   The first 8 bytes are two 4 byte ints representing the # of rows and columns
#   in the matrix. Every 4 bytes afterwards is an element of the matrix in
#   row-major order.
# Arguments:
#   a0 (char*) is the pointer to string representing the filename
#   a1 (int*)  is a pointer to an integer, we will set it to the number of rows
#   a2 (int*)  is a pointer to an integer, we will set it to the number of columns
# Returns:
#   a0 (int*)  is the pointer to the matrix in memory
# Exceptions:
#   - If malloc returns an error,
#     this function terminates the program with error code 26
#   - If you receive an fopen error or eof,
#     this function terminates the program with error code 27
#   - If you receive an fclose error or eof,
#     this function terminates the program with error code 28
#   - If you receive an fread error or eof,
#     this function terminates the program with error code 29
# ==============================================================================
read_matrix:
    addi sp, sp, -16
    sw ra, 0(sp)
    sw s0, 4(sp)
    sw s1, 8(sp)
    sw s2, 12(sp)

    mv s1, a1               # s1: pointer of row number
    mv s2, a2               # s2: pointer of col number
    li a1, 0
    jal fopen
    li t0 -1
    beq t0, a0, fopen_error
    mv s0, a0               # s0: fd

    # read row number
    li a2, 4
    mv a1, s1
    jal fread
    li a2, 4
    bne a2, a0, fread_error
    # read col number
    mv a0, s0
    mv a1, s2
    jal fread
    li a2, 4
    bne a2, a0, fread_error

    # calculate total num of bytes
    lw t0, 0(s1)
    lw t1, 0(s2)
    mul t0, t1, t0
    slli s1, t0, 2          # Now s1 is total number of bytes. s2 is useless

    # allocate memory and get the pointer
    mv a0, s1
    jal malloc
    beq a0, zero, malloc_error
    mv s2, a0               # Now s2 is the allocated pointer

    # read the matrix
    mv a0, s0
    mv a1, s2
    mv a2, s1
    jal fread
    bne a0, s1, fread_error

    mv a0, s0
    jal fclose
    bne a0, zero, fclose_error

    mv a0, s2

    lw ra, 0(sp)
    lw s0, 4(sp)
    lw s1, 8(sp)
    lw s2, 12(sp)
    addi sp, sp, 16
    jr ra

# ==============================================================================
# error handlers
# ==============================================================================
malloc_error:
    li a0, 26
    j exit
fopen_error:
    li a0, 27
    j exit
fclose_error:
    li a0, 28
    j exit
fread_error:
    li a0, 29
    j exit
```

</div>

## write_matrix

<div class="highlight">

``` bash
# ==============================================================================
# FUNCTION: Writes a matrix of integers into a binary file
# FILE FORMAT:
#   The first 8 bytes of the file will be two 4 byte ints representing the
#   numbers of rows and columns respectively. Every 4 bytes thereafter is an
#   element of the matrix in row-major order.
# Arguments:
#   a0 (char*) is the pointer to string representing the filename
#   a1 (int*)  is the pointer to the start of the matrix in memory
#   a2 (int)   is the number of rows in the matrix
#   a3 (int)   is the number of columns in the matrix
# Returns:
#   None
# Exceptions:
#   - If you receive an fopen error or eof,
#     this function terminates the program with error code 27
#   - If you receive an fclose error or eof,
#     this function terminates the program with error code 28
#   - If you receive an fwrite error or eof,
#     this function terminates the program with error code 30
# ==============================================================================
write_matrix:
    addi sp, sp, -20
    sw ra, 0(sp)
    sw s0, 4(sp)
    sw s1, 8(sp)
    sw s2, 12(sp)
    sw s3, 16(sp)

    mv s0, a1               # s0: pointer of matrix
    mv s1, a2               # s1: row num
    mv s2, a3               # s2: col num
    # open the file and get the fd
    li a1, 1
    jal fopen
    li t0, -1
    beq t0, a0, fopen_error
    mv s3, a0               # s3: fd

    # write row & col numbers
    addi sp, sp, -8
    sw s1, 0(sp)
    sw s2, 4(sp)
    mv a1, sp
    li a2, 2
    li a3, 4
    jal fwrite
    li a2, 2
    bne a2, a0, fwrite_error
    addi sp, sp, 8

    # write the matrix
    mv a0, s3
    mv a1, s0
    mul s0, s1, s2          # Now, s0 is total num of elem
    mv a2, s0
    li a3, 4
    jal fwrite
    bne a0, s0, fwrite_error

    # close the file
    mv a0, s3
    jal fclose
    bne a0, zero, fclose_error

    lw ra, 0(sp)
    lw s0, 4(sp)
    lw s1, 8(sp)
    lw s2, 12(sp)
    lw s3, 16(sp)
    addi sp, sp, 20
    jr ra

# ==============================================================================
# error handlers
# ==============================================================================
fopen_error:
    li a0, 27
    j exit
fclose_error:
    li a0, 28
    j exit
fwrite_error:
    li a0, 30
    j exit
```

</div>

---

> 本文首发于知乎：[原文链接](https://zhuanlan.zhihu.com/p/625763416)
