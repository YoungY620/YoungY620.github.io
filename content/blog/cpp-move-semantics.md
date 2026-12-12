---
title: "智能指针、移动语义 和 右值"
date: 2024-11-01
tags: [C++, 语言]
author: "杨翌"
aliases: ["blog/智能指针、移动语义-和-右值"]
---

参考：

- [LearnCPP](https://www.learncpp.com/cpp-tutorial/introduction-to-smart-pointers-move-semantics/) ：非常优秀的教程。与某些众所周知的 C++11 经典书籍 不同，作者从语言的设计动机出发讲解，篇幅虽然长，但非常优雅易懂。（而且看起来不止我一人这样认为：[About / Contact / Support LearnCpp.Com – Learn C++](https://www.learncpp.com/about/#Endorsements)）
- [Understanding when not to std::move in C++ | Red Hat Developer](https://developers.redhat.com/blog/2019/04/12/understanding-when-not-to-stdmove-in-c)

> The great books are read because they have been read. They form a sort of social glue. —— 出自 2011年考研英语一 Part B（doge

# 引入智能指针

一切的出发点：因为传统指针有多种情况 使 `delete ptr` 被跳过（提前 return、抛出异常等），我们希望自动回收内存。以此出发，我们设计了一个智能指针，并在优化设计的过程中引入了移动语义和右值。

那么 智能指针 本质上就是 利用 **包装类（即智能指针）的自动析构过程** 实现 **将堆上的手动回收 转化为 栈上的自动回收**。 智能指针对象在栈上，指向的内存却在堆上。在栈空间的收缩过程中 回收智能指针，而堆上内存指针作为成员变量在智能指针的析构过程自动回收。

```cpp
template <typename T>
class Auto_ptr1{
	T* m_ptr;
public:
	// Pass in a pointer to "own" via the constructor
	Auto_ptr1(T* ptr=nullptr):m_ptr(ptr){}
	// The destructor will make sure it gets deallocated
	~Auto_ptr1(){
		delete m_ptr;
	}
	// Overload dereference and operator-> so we can use Auto_ptr1 like m_ptr.
	T& operator*() const { return *m_ptr; }
	T* operator->() const { return m_ptr; }
};
```

但这样是不够的。

# 第一种：不区分复制和移动的 auto_ptr

为了避免悬挂指针，auto_ptr 必须独占指针的所有权，因此引入 移动。auto_ptr 在 复制构造函数&复制赋值符号 中实现 **移动语义**：即 move-from 指针赋值 nullptr，move-to 指针赋值为 move-from。

> 如今 C++ 中已经区分了 复制构造函数/赋值符号 和 移动构造函数/赋值，
> 移动构造/赋值：入参是 右值引用（即 `T&& t`），
> 复制构造/复制：入参是 左值引用（即 `T& t`），
> 但 可见 auto_ptr （C++98）中是没有区分的，只有 `T& t` 一种入参的构造函数和赋值。

> 另外， `T&& t` 中的 t 不是右值。它是 `T&&` 类型的 左值。

```cpp
template <typename T>
class Auto_ptr2
{
	T* m_ptr;
public:
	Auto_ptr2(T* ptr=nullptr)
		:m_ptr(ptr){}
	~Auto_ptr2(){
		delete m_ptr;
	}
	Auto_ptr2(Auto_ptr2& a){
		m_ptr = a.m_ptr; 
		a.m_ptr = nullptr; 
	}
	// An assignment operator that implements move semantics
	Auto_ptr2& operator=(Auto_ptr2& a) {
		if (&a == this)
			return *this;
		delete m_ptr; 
		m_ptr = a.m_ptr; 
		a.m_ptr = nullptr; 
		return *this;
	}

	T& operator*() const { return *m_ptr; }
	T* operator->() const { return m_ptr; }
	bool isNull() const { return m_ptr == nullptr; }
};
```

那么不区分 赋值 和 移动 的缺点：

- 生命周期转移 导致 move-from 被莫名其妙地销毁：
	- 假设一个函数入参类型实现了 基于移动语义的构造函数，当 move-from 参数被传入函数（一个作用域）时，其作用域变为 move-to 的作用域（被调用函数），在函数作用域后被销毁了。这类似 rust 中使用移动传递函数参数。
- 复制和移动混在一起，只能通过查看具体实现来区分
	- `res1 = res2` 时，如果不查看具体实现 无法分辨 移动 或 复制，甚至无法判断 res2 是否被更改了！
	- 同理，很难实现 STL 对移动语义的兼容，使人迷惑。

# 右值引用

未找到官方定义，但 [M.2 — R-value references](https://www.learncpp.com/cpp-tutorial/rvalue-references/)、[M.3 — Move constructors and move assignment](https://www.learncpp.com/cpp-tutorial/move-constructors-and-move-assignment/) 中包含了详尽的对于这种设计的解释。

总结来说：右值引用是为了 实现移动语义 而引入的概念。

- 用来标识移动语义：
	- 包含移动语义的函数，入参类型就是右值引用。比如每个类都会区分 移动构造函数 和 复制构造函数。
	- 由于对 `T&` 和 `T&&` 之间的区分， `res1 = res2` 和 `res1 = new T(res2)` 具体是 移动还是复制， 不需要通过查看实现来判断了。
- `std::move` 是专门用来将左值转化为右值的

另外还要区分 左/右值（l/r-value） 和 左/右值引用（l/r-value reference）：

```c++
int main()
{
    int a {1};                  // a is lvalue, '1' is rvalue
    int& b {a};                 // b is a lvalue reference. b itself is a lvalue.
    int&& c {1};                // c is a rvalue reference. c itself is a lvalue.
    int&& d = std::move(a);     // std::move(lvalue) is a rvalue
    int&& e = std::move(b); 
    int&& f = std::move(c);     // c itself is a lvalue, so can be 'moved'.
    return 0;
}
```

> （个人理解）Rust 和 C++ 都引入了移动语义。区别是 Rust 以移动为主，复制需要特殊指出，而 C++ 希望兼容以前默认的 复制语义，所以移动需要特殊指出（`std::move`），所以所有命名对象在C++ 中都是左值。 

那么，常见的关于右值的性质就显得很合理了：

- **在当前语句之后无法使用**：可认为是移动语义的性质
	- 比如 常量（如 `int i = 5;`）、表达式 （如 `new T` 、 `1+2`） 显然是用后即失效的。
	- 即使赋值给 右值引用 `T&& t`，t 本身是左值，无法当作右值使用
	- 而对于 左值：使用 `std::move` 转化为右值，这意味着告诉 编译器，这个变量我之后不会使用了。
		- （与 rust 不同，只有不用（move）是默认的，之后还用需要声明（可变/不变引用））
		- move 之后的左值内容未定义，因此不应该使用。 
- **生命周期延续**：所谓的延续，实际上是转移。变量所有权交给了 move-to 变量，生命周期自然要跟随 move-to 变量
	- 经典的例子：
	```cpp
	int main()
	{
		auto&& rref{ Fraction{ 3, 5 } }; // r-value reference to temporary Fraction
		// f1 of operator<< binds to the temporary, no copies are created.
		std::cout << rref << '\n';
		return 0;
	} // rref (and the temporary Fraction) goes out of scope here
	``` 
	- 实际上，右值引用作为函数入参 引发的 生命周期迁移 也是移动语义的性质（这点和 rust 的移动是一致的）

> 抽象的 [cpp reference](https://en.cppreference.com/w/cpp/language/value_category) 。

# 函数的返回值：减少复制、避免内存错误

首先，如没有优化，函数的返回值首先会被 复制或移动 到一个临时变量，然后再有这个临时变量 移动/赋值 到调用者函数中的接收变量。编译器会进行 复制/移动消除（copy/move elision） 的优化，消除不必要的复制或移动。这和 C++ 版本有关。

左值引用/右值引用 都不应用作 函数返回值。引用作为返回值时，指向的堆内存被回收将导致悬挂指针。而后文的智能指针包裹着动态变量指针返回，所指向的动态内存不变，避免了这个问题。

另外，`std::move` 也不能滥用，尤其是移动语义用于函数返回值时。比如 [Ref](https://developers.redhat.com/blog/2019/04/12/understanding-when-not-to-stdmove-in-c) 中指出了两种滥用，会干扰编译器的优化。

# 第二种：区分了 复制/移动 的 unique_ptr

unique_ptr 就是区分 复制/移动语义 之后的 auto_ptr。它实现了基于移动的、入参是 右值引用的 构造函数和赋值符，同时禁用了 复制语义。

![](../assets/Pasted-image-20230628121548.png)

```cpp
template<typename T>
class Auto_ptr5{
	T* m_ptr;
public:
	Auto_ptr5(T* ptr = nullptr):m_ptr(ptr){}

	~Auto_ptr5(){
		delete m_ptr;
	}
	// Copy constructor -- no copying allowed!
	Auto_ptr5(const Auto_ptr5& a) = delete;
	// Move constructor
	// Transfer ownership of a.m_ptr to m_ptr
	Auto_ptr5(Auto_ptr5&& a) noexcept: m_ptr(a.m_ptr){
		a.m_ptr = nullptr;
	}
	// Copy assignment -- no copying allowed!
	Auto_ptr5& operator=(const Auto_ptr5& a) = delete;
	// Move assignment
	// Transfer ownership of a.m_ptr to m_ptr
	Auto_ptr5& operator=(Auto_ptr5&& a) noexcept{
		// Self-assignment detection
		if (&a == this)
			return *this;
		// Release any resource we're holding
		delete m_ptr;
		// Transfer ownership of a.m_ptr to m_ptr
		m_ptr = a.m_ptr;
		a.m_ptr = nullptr;
		return *this;
	}
	T& operator*() const { return *m_ptr; }
	T* operator->() const { return m_ptr; }
	bool isNull() const { return m_ptr == nullptr; }
};
```

## 注意事项：

- 访问托管对象：智能指针本身可以隐式转换为布尔值，用来检查是否是非空指针。

```cpp
int main(){
	std::unique_ptr<Resource> res{ new Resource{} };
	if (res) // use implicit cast to bool to ensure res contains a Resource
		std::cout << *res << '\n'; // print the Resource that res is owning
	return 0;
}
```

- 使用 `make_unique` 而不是自己创建 `unique_ptr` 对象
- `unique_ptr` 只能分配在栈上。
	- 方法就是使用 `make_unique`
	- 分配在堆上将无法发挥 “智能指针” 的作用
	- 如果使用堆上内存分配了（比如是某个对象的成员变量），也要在相应的析构过程实现自动回收
- 不推荐将 智能指针 作为函数入参类型：
	- 由于智能指针已经禁用了复制，所以只能通过移动传入，但指针会在被调用函数结束后被销毁，这样后续就无法再使用这个指针了
	- 也可以传 智能指针 的引用：不推荐
		- 只有当需要更改 智能指针 本身时，可以这么做
	- 正确做法是，通过智能指针的 `get` 方法将托管对象传入。

> 说个题外话，**为什么在单线程中限制可变引用数量**： [这篇文章](https://manishearth.github.io/blog/2015/05/17/the-problem-with-shared-mutability/) 解释了 Rust 的设计权衡。它指出，单进程程序 依然会产生 在并发程序中出现的 读写错误。当然上文只传入一个 智能指针的 可变引用 不存在这个问题。

# 第三种：共享指针/指针计数器 shared_ptr

我们如果 想要 多个变量 共享使用 一个动态内存，同时 依然保证内存的 自动释放 呢？我们需要一个额外的内存 （control block） 来保存 “有多少个指针变量指向这块内存”

![](../assets/Pasted-image-20230628121837.png)

## 注意事项

- 如果需要多个指向同一资源的 shared_ptr，请始终复制现有 shared_ptr
	- 根据上述示意图，两个单独声明的 shared_ptr 将分别维护一个 control block、分别进行引用计数
- unique_ptr 可以转化为 shared_ptr ，反之不能
