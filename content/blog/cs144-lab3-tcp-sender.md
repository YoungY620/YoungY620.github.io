---
title: "【CS144 Lab3】实现一个TCP网络栈之发送端"
date: 2023-05-11
tags: [CS144, 计算机网络]
cover: "../assets/covers/CS144-Lab3实现一个TCP网络栈之发送端.jpg"
author: "杨翌"
aliases: ["blog/CS144-Lab3实现一个TCP网络栈之发送端"]
---

![](../assets/covers/CS144-Lab3实现一个TCP网络栈之发送端.jpg)

课程网站：<a href="https://cs144.github.io/" class="wrap external" target="_blank" rel="nofollow noreferrer">CS 144: Introduction to Computer Networking</a>

“怎么实现” 没什么意思，这里主要总结一些 在未来项目中也可能用到的 思路和感想。

## Lab 3 的问题

总结一下需要实现的几个方法：push、maybe_send、receive、tick。

同时包括了这几条线索，在主线当中维护着多条暗线：

- 主线：填充窗口（filling the window）
  - `receive` 函数：sender 根据 receiver 发来的 `TCPReceiverMessage` 动态调整自己维护的窗口边界。
  - `push` 函数：**在可以确保窗口正确的前提下**，生成尽可能多的 `TCPSenderMessage` 来填满这个窗口。生成的信息 只需要放入某个队列等待发送即可。
  - `maybe_send` 函数：即将由 `push` 放到待发送队列中的信息返回。由此三个函数构成了一个流程
- 暗线：时钟和重传。
  - 每次 send（在调用 `maybe_send` 时）之后，都要保证 Clock 是正在计时的。
  - 每次调用 `tick` 检查 **是否超时（expired）** ，超时则重传。**注意 `tick` 是唯一可能第一时间发现超时的。**
  - 当发现没有 “待确认” 的 `TCPSenderMessage` 时，将时钟停止。首先，只有 `receive` 中有机会能第一时间发现 “没有待确认信息”；其次，**注意是停止，与超时有区别**
- 暗线：维护连续重试次数。
  - 当发现 超时时，加一。（只可能在 `tick` 中）
  - 当有待确认的信息被确认，归零。（只可能在 receive）

另外，**push 有个特殊情况是当window_size=0，要假装window_size=1**，这将导致实际生成的信息溢出 window。这只需要在 window_size 相关的判断中使用 `<=` 即可。

那么，Sender 的 attributes 设计：

<div class="highlight">

``` cpp
class TCPSender
{
  Wrap32 isn_;
  Clock ck;
  Wrap32 left_edge;
  /* used to define 3 critical range starting from left_edge. 
    `window_width` is the the value returned by receiver with TCPReceiverMessage.
    `sent_width` is the number of TCPSenderMessages having been sent but not acknowledged.
        In other words, it equals the number of seqno in msgs_to_resend.
    `outstanding_width` is the number of TCPSenderMessages which is generated but not acknowledged. 
        In other words, it equals the number of seqno in both msgs_to_resend and msgs_to_send. */
  uint64_t window_width {1}, sent_width {0}, outstanding_width {0};
  std::list<TCPSenderMessage> msgs_to_resend{};
  std::list<TCPSenderMessage> msgs_to_send {};

  /* The nost recent seqno having been acknowledged used as a checkpoint. */
  uint64_t last_acknowledged {0};
  /* next seqno after the last byte having been sent */
  uint64_t last_sent {0};
  bool first {true}, closed {false};

  uint64_t n_retrials {0};
}
```

</div>

## push 的实现

### 从异构到统一

根据 Lab 2 中的描述。 `TCPSenderMessage` 中的 FIN 和 SYN 都要占据一个（抽象的）字节，因此导致了 sequence number、absolute sequence number 和 index 之间的区别。

<figure data-size="normal">
<img src="https://picx.zhimg.com/v2-1df91ac9051534cdeb88a1146b11d82d_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb lazy" data-rawwidth="964" data-rawheight="439" data-size="normal" data-caption="" data-original="https://picx.zhimg.com/v2-1df91ac9051534cdeb88a1146b11d82d_r.jpg?source=d16d100b" data-actualsrc="https://picx.zhimg.com/v2-1df91ac9051534cdeb88a1146b11d82d_720w.jpg?source=d16d100b" width="964" />
</figure>

而 `TCPSenderMessage`：

<div class="highlight">

``` cpp
struct TCPSenderMessage
{
  Wrap32 seqno { 0 };
  bool SYN { false };
  Buffer payload {};
  bool FIN { false };

  // How many sequence numbers does this segment use?
  size_t sequence_length() const { return SYN + payload.size() + FIN; }
};
```

</div>

异构的地方在于，SYN 和 FIN 用 长度不变的布尔值 表示，而 payload 却是可变长度的 字符串。而他们在填充窗口的过程中，需要被统一的 sequence_length 限制。

**思路是** 上层只考虑 sequence_length 的限制，信息的长度一个一个的加，把 SYN 和 FIN 在逻辑上当成特殊符号，而不是布尔值。而下层负责具体地考虑信息长度能不能加，以及怎样加（延长 payload 或者将 SYN/FIN 从 false 变为 true 等）。

### 实现

每一层函数调用都是一次抽象。每一层抽象都尽可能做 **最简单（最不容易出错）的事**。

将一部分代码提出成为辅助函数（helper function），并不能只是为了让 “主代码” 更短，根本原因是让 “主逻辑” 更短。

如下，就是不断循环通过 `push_one_normal_msg` 生成新信息，直到不能生成为止。

<div class="highlight">

``` cpp
void TCPSender::push( Reader& outbound_stream ) {
  if(window_width == 0 && outstanding_width == 0){ // 当 window_size = 0 的特殊情况
    push_probe_msg(outbound_stream);
  }else{
    while(push_one_normal_msg(outbound_stream));
  }
}
```

</div>

而 `push_one_normal_msg` 中，则是先定义一个长度为 0 的 message，然后一个一个地（使用 `extend_byte` ）增加长度，直到不能加为止。最后是必要的状态维护，以及推入等待序列。

<div class="highlight">

``` cpp
bool TCPSender::push_one_normal_msg( Reader& outbound_stream ){
  TCPSenderMessage msg{
    .seqno = left_edge + outstanding_width,
    .SYN = false,
    .payload = {},
    .FIN = false,
  };
  while(extend_byte(msg, outbound_stream));

  if(msg.sequence_length() == 0){
    return false;
  }
  first = false;
  if ( msg.FIN ) {
    closed = true;
  }
  msgs_to_send.push_back(msg);
  return true;
}
```

</div>

最后在 `extend_byte` 中，才是真正的判断。但因为只需要考虑加一个字符，所以真正的判断反而也更简单了。

<div class="highlight">

``` cpp
/* Only try to append ONE byte to the msg */
bool TCPSender::extend_byte(TCPSenderMessage& msg, Reader& outbound_stream){
  if(window_width <= outstanding_width){ return false; }
  if(first && !msg.SYN){
    msg.SYN = true;
    outstanding_width ++;
    return true;
  }
  if(msg.payload.length() < TCPConfig::MAX_PAYLOAD_SIZE && outbound_stream.bytes_buffered() != 0){
    string_view next = outbound_stream.peek();
    msg.payload = {string(msg.payload) + string(next)};
    outbound_stream.pop(next.length());
    outstanding_width += next.length();
    return true;
  }
  if(!closed && !msg.FIN && outbound_stream.is_finished() && outbound_stream.bytes_buffered() == 0){
    msg.FIN = true;
    outstanding_width ++;
    return true;
  }
  return false;
}
```

</div>

## 时钟的设计和实现

对时钟的建模，是在不断重构地过程中逐渐清晰的。**勇于重构有时反而是最省时间的方式。**

### 有限状态建模：使用经典模型进行系统思考

**重点在于使用”状态建模“这个工具。**

要意识到 时钟停止 和 Expired 是不能等价的。当 待确认信息队列 为空，则 时钟停止，而在 tick 中，当时钟 超时（expired） 则说明有 待确认信息 需要重发。两者情况是相冲突的。

<figure data-size="normal">
<img src="https://picx.zhimg.com/v2-0d310b4c3c58bcf297626acc09678440_720w.jpg?source=d16d100b" class="origin_image zh-lightbox-thumb lazy" data-rawwidth="731" data-rawheight="349" data-size="normal" data-caption="" data-original="https://pica.zhimg.com/v2-0d310b4c3c58bcf297626acc09678440_r.jpg?source=d16d100b" data-actualsrc="https://picx.zhimg.com/v2-0d310b4c3c58bcf297626acc09678440_720w.jpg?source=d16d100b" width="731" />
</figure>

根据粗浅的信息理论，三个状态至少要两个二元变量表示，单独考虑 `elapsed_ms`是不够的。一个是 布尔值 `active`，一个是过去的时间 `elapsed_ms`（大于等于设定时间则表示超时）。

- 状态 Stopped：当 `active = false` ，`elapsed_ms` 随意
- 状态 Running：`active = true && elapsed_ms < expireation_time_in_ms`
- 状态 Expired：`active = true && elapsed_ms >= expireation_time_in_ms`

**Expired 时不可能被 stop 而跳到 stopped。** 因为expired 一定是在 tick 时第一个发现，若超时则时钟重新计时。

### 实现

在 src/tcp_sender.hh：

<div class="highlight">

``` cpp
class Clock{
  uint64_t elapsed_ms {0}, expiration_time_in_ms;
  uint64_t origin_expiration;
  bool active {false};

  void set_expiration( uint64_t expiration_time );
public:
  Clock( uint64_t expiration_time );
  bool is_expired() const;
  bool is_stopped() const;
  bool is_running() const;
  void restart();
  void stop();
  void tick( uint64_t ms_since_last_tick );

  void reset_expiration();
  void double_expiration();
};
```

</div>

在 src/<a href="http://tcp_sender.cc" class="external" target="_blank" rel="nofollow noreferrer"><span class="invisible">http://</span><span class="visible">tcp_sender.cc</span><span class="invisible"></span></a>：

<div class="highlight">

``` cpp
Clock::Clock( uint64_t expiration_time)
  : expiration_time_in_ms(expiration_time)
  , origin_expiration(expiration_time)
{}

bool Clock::is_expired() const
{
  return active && elapsed_ms >= expiration_time_in_ms;
}

bool Clock::is_running() const{
  return active && elapsed_ms < expiration_time_in_ms;
}

bool Clock::is_stopped() const{
  return !active;
}

void Clock::restart(){
  active = true;
  elapsed_ms = 0;
}

void Clock::reset_expiration(){
  set_expiration(origin_expiration);
}

void Clock::double_expiration(){
  set_expiration(expiration_time_in_ms << 1);
}

void Clock::set_expiration(uint64_t expiration_time){
  expiration_time_in_ms = expiration_time;
}

void Clock::tick(uint64_t ms_since_last_tick){
  elapsed_ms += ms_since_last_tick;
}

void Clock::stop(){
  assert(is_running());
  active = false;
}
```

</div>

---

> 本文首发于知乎：[原文链接](https://zhuanlan.zhihu.com/p/628432616)
