---
title: "【UCB CS161 计算机安全 Proj 1】穿过太空废墟的黑客之旅"
date: 2023-07-17
tags: [CS161, 安全]
cover: "../assets/covers/UCB-CS161计算机安全Proj1穿过太空废墟的黑客之旅.jpg"
author: "杨翌"
aliases: ["blog/UCB-CS161计算机安全Proj1穿过太空废墟的黑客之旅"]
---

![](../assets/covers/UCB-CS161计算机安全Proj1穿过太空废墟的黑客之旅.jpg)

最近发现很有趣的关于计算机安全的课程：[CS 161: Computer Security](https://cs161.org/)。这门课将 Project 设计为文字冒险游戏，你需要利用课上所学的知识，破解 the former Gobian Union 遗留的卫星，窃取虚拟主机中的文件内容，了解背后的惊天阴谋（大雾）。

个人实现：[YoungY620/ucb-cs161-computer-security (github.com)](https://github.com/YoungY620/ucb-cs161-computer-security/tree/main)

Project 1 的意义并不在于学习内存漏洞攻击的技巧（毕竟都是已知的，且已经开发出补丁的漏洞），而在于了解黑客的攻击方法和攻击思路，在开发软件过程中编写更安全的代码，在使用 gcc 等工具时选择合适的编译选项，同时巩固对计算机组成的理解。

## Remux: Stack Smashing

### 实现原理

系统是通过向 栈 中压入和弹出栈帧来实现函数的调用和返回的，一个栈帧代表一个函数的信息，伴随函数的生命周期。

x86 中的一个栈帧如下。其中只需要注意 rip 是 函数返回后代码需要跳转到的地址，buf 是局部变量空间的一个数组。stack smashing 就是通过设法越界写入 buf，修改 rip 的值为恶意代码的地址。这样当该函数返回时，会自动跳转到恶意代码开始执行。

<figure data-size="small">
<img src="https://picx.zhimg.com/v2-a8bd052cee7d3642808f6b6fd0c5538a_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="small" data-rawwidth="678" data-rawheight="590" data-original="https://pic1.zhimg.com/v2-a8bd052cee7d3642808f6b6fd0c5538a_r.jpg?source=d16d100b" width="678" />
</figure>

### 设置 stdout 编码（encoding）

python3 中，默认输出为 utf-8，除了 ASCII 范围之外的字符都占 16 位。例如 `\x80` 输出为 `0xc2 0x80` 而不是 `\x80` 。

按照教程，在 python 3.7 以上环境可以这样：

``` python
import sys

sys.stdout.reconfigure(encoding='latin1')
```

但 reconfigure 是在 python 3.7 以后引入的。较早的 python3 版本可以对 stdout 进行一层包装：

``` python
import codecs
import sys

sys.stdout = codecs.getwriter("latin1")(sys.stdout.buffer)
```

### 为什么不会触发 Segfaults？为什么能利用这些漏洞？

为什么同样是内存越界写入了，正确的 stack smashing 不触发 段错误，而如果越界写入其他数据就会触发 段错误呢？比如在上文没有设置标准输出为 Latin1 而是 utf-8 时。

在项目 starter code 的 Makefile 中，为 源码编译 加上了 `-fno-stack-protector` 的 flag。关闭 栈保护之后，编译器不会插入检查缓存区溢出的代码。

因此本实验中，内存越界本身不会触发 segfault。关键是 检查要覆写的恶意代码地址 是不是对准了 RIP 的位置。 当找不到跳转的地址时就会触发 segfault。

完整指令：

``` text
cc -g -ansi -O0 -fno-stack-protector -Wall -Werror -fno-pic -static -fno-pie -z execstack orbit.c -o orbit
```

关于 其他的 flag 如下。本实验主动关闭了 栈不可执行标记、禁用优化、禁用位置无关代码，否则我们无法利用这些 已经被发现并解决的 内存漏洞。

- -g：在编译后的可执行文件中包含调试信息
- -ansi：使用C语言的ANSI标准编译
- -O0：不优化生成的代码
- -fno-stack-protector：禁用堆栈保护机制
- -Wall：启用所有警告信息
- -Werror：将警告信息视为错误
- -fno-pic：不生成与位置无关（position-independent）的代码
- -static：静态链接程序
- -fno-pie：不生成与位置无关（position-independent）的可执行文件
- -z execstack：在我的堆栈中将二进制文件标记为可执行文件

## Spica: 整数转换漏洞

### 实现原理

同样的原理，Stack Smashing。恶意代码注入栈中，恶意代码地址要对准 RIP 的位置。

只是这次通过 整数转换漏洞 跳过边界检查。原理是 size 的类型为有符号数 `int8_t` ，而传入`fread` 之后会转换为 无符号数。一个负数 size 可以通过边界检查，但会被转化为一个巨大的无符号数造成缓冲区溢出。

``` c
void display(const char *path)
{
    char msg[128];
    int8_t size;
    memset(msg, 0, 128);

    FILE *file = fopen(path, "r");
    if (!file) {
        perror("fopen");
        return;
    }
    size_t n = fread(&size, 1, 1, file);
    if (n == 0 || size > 128)
        return;
    n = fread(msg, 1, size, file);

    puts(msg);
}
```

### 查看/调试二进制输出：xxd

我们的脚本 egg 输出的都是二进制格式，很多没办法解析为可打印字符。怎样查看输出是否如我们所预期呢？可以使用 xxd 和管道来查看。比如查看 spica 中生成的输入文件 navigation：

``` text
pwnable:~$ cat navigation | xxd
00000000: ff41 4141 4141 4141 4141 4141 4141 4141 .AAAAAAAAAAAAAAA
00000010: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000020: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000030: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000040: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000050: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000060: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000070: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000080: 4141 4141 4141 4141 4141 4141 4141 4141 AAAAAAAAAAAAAAAA
00000090: 4141 4141 4150 fcff bf6a 3258 cd80 89c3 AAAAAP...j2X....
000000a0: 89c1 6a47 58cd 8031 c050 682f 2f73 6868 ..jGX..1.Ph//shh
000000b0: 2f62 696e 545b 5053 89e1 31d2 b00b cd80 /binT[PS..1.....
000000c0: 0a
```

## Polaris: stack canaries

使用 栈保护字符 （stack canaries） 相关的 flag：`-fno-stack-protector` （禁用栈保护）。加这个 flag 就可以禁用 stack canaries 了。下面为了破解 stack canaries，利用的是 stack canaries 泄露的攻击形式。

同样是边界检查的疏漏。检查了头两个字符 `\x` 之后没有检查后面是否还有两个数字符（0~9）。利用这一点，可以吞掉末尾的 `\0` 造成数组越界读取。

``` c
void dehexify() {
    struct {
        char answer[BUFLEN];
        char buffer[BUFLEN];
    } c;
    int i = 0, j = 0;

    gets(c.buffer);

    while (c.buffer[i]) {
        if (c.buffer[i] == '\\' && c.buffer[i+1] == 'x') {
            int top_half = nibble_to_int(c.buffer[i+2]);
            int bottom_half = nibble_to_int(c.buffer[i+3]);
            c.answer[j] = top_half << 4 | bottom_half;
            i += 3;
        } else {
            c.answer[j] = c.buffer[i];
        }
        i++; j++;
    }

    c.answer[j] = 0;
    printf("%s\n", c.answer);
    fflush(stdout);
}
```

比如，如果末尾是 `\\`、 `x`、 `\0`、 `\0` 四个字符，他们将合并为一个字符写入 `answer[j]` ，同时忽略 `\0` 。再一次进入 `while` 循环时，`buffer[i]` 可能不为空，但如果 `x` 是第14个元素（下标13），那么此时 i 其实已经越界了。只要没有遇到 `\0` 还能继续往下读。

但还没有完。原程序 按照自己的逻辑 将 buffer 之后的 canaries 码转录到 answer 数组中，输出以等待我们的读取。这样就完成了 栈保护码 canaries 的泄露。

## Vega: off-by-one vulnerable

什么是 off-by-one 漏洞？这种漏洞需要至少两层函数调用，在最里层的函数中有一个缓冲区临时变量 `buff`，通过对 `buff` 越界访问仅一个字节，篡改指令跳转链。以下是攻击的过程：

<figure data-size="normal">
<img src="https://picx.zhimg.com/v2-495547c2e577a1a614e1bc03146feed2_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="normal" data-rawwidth="1355" data-rawheight="537" data-original="https://picx.zhimg.com/v2-495547c2e577a1a614e1bc03146feed2_r.jpg?source=d16d100b" width="1355" />
</figure>

- 第一层函数返回
  - 图一：初始的正常情况
  - 图二：通过 buff 数组越界，改写 SFP 的后 8 bits，使 SFP 指向 buff 内部
    - 此时 SFP 是错误的，所以称作 FSP
    - SFP 就是 旧的 EBP，表示外层函数栈帧的栈底
    - 这一步的关键作用在于，根据 calling convention， SFP 之上一定是 函数返回时代码跳转地址 RIP。本来由于边界检查， RIP 是无法修改的，但因为 SFP 指向位置发生了变化，使得系统认为的 RIP 处于了可修改的 buff 范围内。
  - 图三：函数返回，回收 buff 空间，即 esp 指向 栈底（即与 ebp 同值）
  - 图四：进一步缩栈，FSP 被取出赋值给 EBP，EBP 指向 buff 内部某个位置
  - 图五：进一步缩栈，RIP 正确，正常返回外层函数
- 第二层返回
  - 图五：初始
  - 图六：释放局部变量，ESP 指向 栈底。**但此时 EBP 中的栈底地址错误** ，ESP 指向了 buff 中某处（与 EBP 同值）
  - 图七：进一步缩栈。原 ESP 指向位置内存值 赋值给 EBP ，但这个值不重要。**关键是系统会认为 ESP 上面一定是 RIP** ，而这个 RIP 是攻击者精心构造的指向恶意代码的指针
  - 图八：进一步缩栈。计算机 误认为 ESP 上边的就是 函数返回后代码跳转地址 RIP。**之后通过这个 “RIP” 跳转到恶意代码**。

那为什么能够实现 改写 SFP 的后 8位呢？（以下参考 [“ASLR Smack & Laugh Reference” by Tilo Müller](http://www.icir.org/matthias/cs161-sp13/aslr-bypass.pdf) 第十章）首先可能是因为边界检查不正确。通常是数组的边界情况考虑不周。

``` c
for (i = 1; i <= size; i++)
    dst[i] = src[i];
```

如上，C语言数组下标是以0开始，`dst[size]` 和 `src[size]` 越界

其次，是对没有 `\0` 结尾的数组使用 `strlen` 计算长度。因为这个函数是依靠 `\0` 来判断的。

具体到这道题，是由于数组边检检查不准确导致的：

``` c
void flip(char *buf, const char *input)
{
    size_t n = strlen(input);
    int i;
    for (i = 0; i < n && i <= 64; ++i)
        buf[i] = input[i] ^ (1u << 5);

    while (i < 64)
        buf[i++] = '\0';
}
```

## Deneb：读后写

虽然这次的 `orbit.c` 检查了输入长度，但我们可以在 `orbit` **检查长度之后** 再向 文件 `hack` 中写入内容。这时写入内容就不受 “小于 128 位” 的限制了。

Deneb 这节就是经典的读写错误：读取数据之后，数据本身又改变了，那么使用数据的时候就使用的是过时的数据。

## Rigel: hacking with ASLR enabled

### 为什么代码段没有随机化

在任务书中的阅读材料（Section 8 of [“ASLR Smack & Laugh Reference” by Tilo Müller](http://www.icir.org/matthias/cs161-sp13/aslr-bypass.pdf).）是建立在 **代码段基址（text段）不会被随机化** 的假设上（见该材料 section 4）。而可能是材料信息过时或默认读者理解，实际情况并不是这样。

发现和下列 gcc 选项 有关：`-no-pie`, `-fno-pie`, `-fno-pic` (没有 `-no-pic` ), `-static` 。

第一节实验（Remus）中，使能 ASLR 之后，代码段和栈都随机化了，但 Rigel 中代码段没有随机化。对 Rumus orbit 程序 使能 ASLR 后 测试：

``` bash
$ cc -g -ansi -O0 -fno-stack-protector -Wall -Werror -fno-pic -fno-pie -z execstack -o orbit-nopic-nostatic orbit.c
$ cc -g -ansi -O0 -fno-stack-protector -Wall -Werror -fno-pie -z execstack -o orbit-pic orbit.c
$ cc -g -ansi -O0 -fno-stack-protector -Wall -Werror -static -fno-pie -z execstack -o orbit-static-pic orbit.c
$ cc -g -ansi -O0 -fno-stack-protector -Wall -Werror -fno-pic -static -fno-pie -z execstack orbit orbit.c
```

|                           |                                         |
|---------------------------|-----------------------------------------|
| gcc 选项                  | 效果                                    |
| -fno-pic -fno-pie         | orbit-nopic-nostatic ：段错误           |
| -fno-pie                  | orbit-pic ：段错误                      |
| -static -fno-pie          | orbit-static-pic ：代码段/栈 均无随机化 |
| -static -fno-pic -fno-pie | orbit：代码段/栈 均随机化               |

由于志不在此，况且已经花了好多时间，就不深究了。。。

### Stack juggling methods

建议阅读的参考资料（Section 8 of [“ASLR Smack & Laugh Reference” by Tilo Müller](http://www.icir.org/matthias/cs161-sp13/aslr-bypass.pdf)） 中，讲了四种用于 绕过 ASLR 的 stack juggling methods。

**ret2ret：**

1.  首先，在汇编代码（这里是 x86）中找到 `ret` 语句。记 这个语句的地址为 `&ret` 。
2.  另外，找到一个栈上的指针变量（如图 Pointer），这个指针指向的同样是 **栈上的内存**。
3.  在 原本 RIP 的位置 到 Pointer 之间的栈上内存都写入 `&ret`
4.  从原本 SFP 位置开始， **由栈底到栈顶的顺序** 写入 shellcode （恶意代码 Payload）
5.  在 局部数组变量 buff 的剩余部分 写入 NOP 指令 （即 `x90` ，执行时什么也不做，用作占位符）
6.  使用某些手段，将 Pointer 的最后8位改为 `x00` 。具体可能是 `strcpy` 自动附在末尾的，也可能是攻击者手动写入的。

`ret` 本质就是出栈 4 bytes 赋值到 eip，而此时栈中是 `&ret`，所以继续重复相同动作，直到出栈 Pointer 赋值到 eip。在攻击触发时，Pointer 一定会指向比原来靠下的位置。我们希望 Pointer 此时指向 buff 中 写入 NOP 的区域，经过 `ret` 语句，eip 跳转到 Pointer 指向的位置开始执行。这样在执行几个 NOP 之后，开始执行 SHELLCODE。

可见，由于 ASLR 栈地址随机性，Pointer 不一定能跳转到理想位置，buff 空间越大，NOP 空间越大，成功率越高。

<figure data-size="small">
<img src="https://pic1.zhimg.com/v2-d71de82bfffed4fff95e4ead8c48a8b7_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="small" data-rawwidth="816" data-rawheight="660" data-original="https://picx.zhimg.com/v2-d71de82bfffed4fff95e4ead8c48a8b7_r.jpg?source=d16d100b" width="816" />
</figure>

**ret2pop：**

当使用 ret2ret，在某些情况写入 buff 一定会将 Pointer 的后 8 位改为 `x00`（比如 strcpy 写入 buff 或被攻击程序自己在末尾写入 `\0`）。由于 Pointer 的随机性，攻击不一定会成功。

ret2pop 希望，直接使用 原本 Pointer 的值作为 SHELLCODE 的起始位置，因此尽量避免修改 Pointer 但依然能将 Pointer 值赋值给 eip，从 Pointer 指向位置开始执行。

<figure data-size="small">
<img src="https://picx.zhimg.com/v2-b1ac5dfc88ee24a7376a5787afb35b64_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="small" data-rawwidth="819" data-rawheight="625" data-original="https://picx.zhimg.com/v2-b1ac5dfc88ee24a7376a5787afb35b64_r.jpg?source=d16d100b" width="819" />
</figure>

一般程序中常出现下面的 pop-ret 组合：

``` text
$ objdump -D vulnerable_prog | grep -B 2 ret
8048466: 5b pop %ebx
8048467: 5d pop %ebp
8048468: c3 ret
```

如果跳转到 0x804876 （ `pop %ebp` ），将出栈 4 bytes 到某个寄存器，再出栈 4 bytes 到 eip，然后从 eip 开始执行。这样，Pointer 之后 4 bytes 的后8位被改为 0x00 ，而 Pointer 本身不受影响，再用 pop 跳过这个被修改的 4bytes，将未被修改的 Pointer 赋值给 eip 继续执行。

**ret2esp：**

- 首先在二进制机器码中找到 0xffe4 这个数，这个数可以被解码为指令 `jmp *esp` 。
- 在 RIP 的位置写入 0xffe4 的地址
- 在 RIP 上方（栈底方向）开始写入 SHELLCODE

当 函数返回时，缩栈并将 RIP 位置的 0xffe4 地址 赋值给 eip。此时 esp 指向 rip 上方，即 shellcode 起始。机器执行 0xffe4（ `jmp *esp` ）开始执行 shellcode。

ret2esp 实际上将 ret2ret 的随机性从运行时，转化为编写 exploit 时。

<figure data-size="small">
<img src="https://pic1.zhimg.com/v2-e7b19359bdf1c82b953fa488ccc56907_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="small" data-rawwidth="772" data-rawheight="663" data-original="https://picx.zhimg.com/v2-e7b19359bdf1c82b953fa488ccc56907_r.jpg?source=d16d100b" width="772" />
</figure>

**ret2eax：**

ret2eax 利用的条件：

- 首先，某些函数会将返回值存入 eax，比如 `strcpy`
- 其次，虽然 `jmp eax` 在漏洞程序代码中不常出现，但在编译后的二进制文件中可以通过 `objdump -D xxxxx| grep -B 2 "call"` 找到

将 RIP 替换为 `jmp eax` 的地址，在函数返回时，从 eax 指向的位置开始执行。通常 eax 是一个连续内存的起始地址，里边写入了 shellcode 代码，比如 `strcpy` 返回值。注意，只有在函数返回时 漏洞才开始触发，在这期间 eax 不能再被更改，所以这只限于 `strcpy` 在函数最后调用的情况。

<figure data-size="small">
<img src="https://picx.zhimg.com/v2-5a6dd7af6674c4ca9d7214a5e7708e83_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb" data-caption="" data-size="small" data-rawwidth="790" data-rawheight="660" data-original="https://pica.zhimg.com/v2-5a6dd7af6674c4ca9d7214a5e7708e83_r.jpg?source=d16d100b" width="790" />
</figure>

### 实现思路

orbit.c 中的 magic 函数 很明显是提示使用 ret2esp。

查找 0xffe4 地址：

``` text
pwnable:~$ ./debug-exploit
Reading symbols from orbit...done.
(gdb) b main
Breakpoint 1 at 0x80484b0: file orbit.c, line 20.
(gdb) r
Starting program: /home/rigel/orbit

Breakpoint 1, main () at orbit.c:20
20 orbit();
(gdb) disas magic
Dump of assembler code for function magic:
 0x08048424 <+0>: push %ebp
 ...
 0x08048443 <+31>: orl $0xe4ff,0x8(%ebp)
 ...
 0x0804846b <+71>: pop %ebp
 0x0804846c <+72>: ret
End of assembler dump.
(gdb) x/4wx 0x08048443
0x8048443 <magic+31>: 0xff084d81 0x8b0000e4 0xe1ba0c4d 0x893e0f83
(gdb) x/4wx 0x08048446
0x8048446 <magic+34>: 0x0000e4ff 0xba0c4d8b 0x3e0f83e1 0xe2f7c889
(gdb) x/i 0x08048446
 0x8048446 <magic+34>: jmp *%esp
(gdb)
```

具体实现如上节 ret2esp 所述。

最后，达成大结局：（**剧透预警**，虽然做前几章的过程中你应该能猜到）

``` text
pwnable:~$ ./exploit
dumb-shell $ cat README
[Epilogue.]

> run evanbot.exe < orbiter.dwg
Good work. You've found the blueprints for the Jupiter ships. Now the real work can
begin. We must not let the innovations of space exploration be used for death and
destruction. We can easily warn everyone on Earth and the Moon, but communication
with the people on Mars may be a challenge...

 * | .
 . \|/
 + --*-- ` *
 + /|\ `
 . / | \ `
 . / | \ `
 | . | ` `
 ._____.-----._ ` `
 _/ \___.--. + ` `
 \____ . ` _
 -.____ `
[To be continued in Project 2...] \ * _

dumb-shell $
```

---

> 本文首发于知乎：[原文链接](http://zhuanlan.zhihu.com/p/644165435)
