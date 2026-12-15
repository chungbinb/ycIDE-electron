# DEELX 1.2

本库使用史寿伟（sswater shi）编写的 DEELX 正则表达式引擎。Copyright 2006–2012 RegExLab.com，原始出处为 [http://www.regexlab.com/deelx/](http://www.regexlab.com/deelx/)。

- [官方说明与再分发条件](https://www.regexlab.com/en/deelx/download.htm)
- [下载压缩包](https://www.regexlab.com/download/?/deelx/deelx.zip) 中的 `deelx.h`，Revision 864
- 原文件 SHA-256 为 `db343d1bb82a0fc8d131412447e1e24cdcb28fa5346c109e0b50dde7bc65f587`

本地保留版权声明，将文件转为 UTF-8，为基类模板成员补充 `this->`，将自带的 `isblank` 改名以避开 Windows 运行库同名声明，替换缓冲区的长度经 `intptr_t` 转换以支持 64 位编译。替换时跳过没有参与匹配的分组，避免对负偏移量做指针运算。
