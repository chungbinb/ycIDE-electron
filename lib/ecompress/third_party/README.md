# miniz

ZIP 读写采用 [miniz 3.1.2](https://github.com/richgel999/miniz/releases/tag/3.1.2) 的发布包 `miniz-3.1.2.zip`。发布包的 SHA-256 为 `f0446d863f9c19926ad9483c523fdc42e42b8d4a6a431d27e09d49c79a140d9a`。

目录 `miniz` 内的 `miniz.c`、`miniz.h` 和 `LICENSE` 从发布包原样提取。支持库只编译一个入口，`impl/windows.cpp` 在该编译单元内包含 miniz 源码。无需另行安装压缩工具或分发 DLL。
