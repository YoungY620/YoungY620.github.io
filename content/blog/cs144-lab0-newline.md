---
title: "【CS144 lab0 Generator: execution of make failed.】递归地转换所有文件的换行符风格"
date: 2023-04-13
tags: [CS144, 计算机网络]
author: "杨翌"
aliases: ["blog/CS144-lab0递归地转换所有文件的换行符风格"]
---

当按照文档执行 `cmake -S . -B build` 之后，执行 `cmake --build build` 出错，完整报错为：

## Generator: execution of make failed. Make command was: /mnt/minnow/scripts/make-parallel.sh -f Makefile &&

即使手动使用 `cd build && make check_webget` 编译并测试，也会遇到 `check_webget (BAD_COMMAND)` ，详见：<a href="https://zhuanlan.zhihu.com/p/494364984" class="internal" target="_blank">iworker：CS144 LAB0 check_webget BAD_COMMAND</a>

**两个报错都是因为：win 中的换行为 \n\r 而 Linux 为 \r。**

使用 dos2unix 结合 find 指令即可修正所有项目文件为 Linux 格式。在 minnow 目录下执行：

<div class="highlight">

``` bash
find . \( -name build -o -name .git \) -prune -o -type f -exec dos2unix -s {} \;
```

</div>

- "find ." 告诉命令从当前目录开始查找
- "\\" 和 "\\" 用于将后面的两个条件分组
- "-name build" 制定删除名为 "build" 的目录
- "-o" 代表逻辑 "OR"，也就是说也会忽略名为 ".git" 的目录
- "-prune" 用于排除与 "-name build" 和 "-name .git" 相匹配的目录
- "-type f" 告诉命令只查找普通文件，不包括目录或其他类型的文件
- "-exec" 用于在找到每个文件时执行一个命令
- "dos2unix -s {} \\" 是被执行的命令，其中 "{}" 代表 "find" 命令找到的每个文件的文件名，"-s" 标志告诉 "dos2unix" 命令仅转换具有 DOS 风格换行符的文件，反斜杠用于转义分号并告诉 Shell 将其作为 -exec 命令的一部分。

这个命令的作用是查找当前目录（包括其子目录）中的所有普通文件，排除名为 "build" 或 ".git" 的目录，将具有 DOS 风格换行符的文件转换为 Unix 风格换行符的文件，使用 "dos2unix" 命令来完成这个转换过程。

---

> 本文首发于知乎：[原文链接](https://zhuanlan.zhihu.com/p/621761250)
