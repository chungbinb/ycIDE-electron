# krnln 命令映射报告（Windows）

- 生成时间: 2026-12-21T15:51:21.176Z
- ABI 契约版本: v1
- ABI 契约文档: docs/krnln-abi-contract.md
- 总命令数: 829
- 已声明: 518
- windows.cpp 非自动桩区符号数为 518，不代表运行验证通过数
- 兼容进程、窗口代码生成、自动化接口分别路由 84、36、189 条，另有 2 条由编译器处理
- 另有 0 条待接入签名，详见 [清单](../lib/krnln/generated/pending-windows.json)
- 兼容进程依赖本机 krnln.fne 5.7#64，使用 YCIDE_KRNLN_FNE 可指定完整文件路径。原库文件不随应用分发。
- 求和、平均值、极值、查找与计算排序在调用端逐条计算表达式。建库和取索引字段使用专用数组格式。其他跨进程条件表达式和任意指针不支持，读命令的通用型结果按文本传回。
- 外部数据库使用 Windows ADO，实际连接需要相应的 ODBC 驱动和数据源。
- 自动桩覆盖: 0
- windows.cpp 中未直接声明的符号数为 311

## ABI 风险分布

- high: 221
- low: 420
- medium: 188

## 返回类型分布

- 变体类型: 2
- 变体型: 6
- 打印设置信息: 2
- 短整数型: 2
- 对象: 6
- 逻辑型: 230
- 日期时间型: 16
- 双精度小数型: 30
- 通用型: 15
- 文本型: 76
- 文本型数组: 6
- 无返回值: 240
- 小数型: 2
- 长整数型: 2
- 整数型: 158
- 整数型数组: 1
- 字节集: 31
- 字节集数组: 1
- 字节型: 1
- 字体: 2

## 未声明命令（前 60）

- krnln.DestroyWin -> krnln_DestroyWin
- krnln.Core403_RecNO -> krnln_Core403_RecNO
- krnln.Core391_zap -> krnln_Core391_zap
- krnln.Core402_skip -> krnln_Core402_skip
- krnln.Core280_GetHDC -> krnln_Core280_GetHDC
- krnln.Core281_cls -> krnln_Core281_cls
- krnln.Core282_GetPixel -> krnln_Core282_GetPixel
- krnln.Core283_SetPixel -> krnln_Core283_SetPixel
- krnln.Core284_LineTo -> krnln_Core284_LineTo
- krnln.Core285_ellipse -> krnln_Core285_ellipse
- krnln.Core286_ArcTo -> krnln_Core286_ArcTo
- krnln.Core287_chord -> krnln_Core287_chord
- krnln.Core288_pie -> krnln_Core288_pie
- krnln.Core289_DrawRect -> krnln_Core289_DrawRect
- krnln.Core290_DrawJBRect -> krnln_Core290_DrawJBRect
- krnln.Core291_FillRect -> krnln_Core291_FillRect
- krnln.Core292_RoundRect -> krnln_Core292_RoundRect
- krnln.Core293_InvertRect -> krnln_Core293_InvertRect
- krnln.Core294_polygon -> krnln_Core294_polygon
- krnln.Core295_SetWritePos -> krnln_Core295_SetWritePos
- krnln.Core296_print -> krnln_Core296_print
- krnln.Core297_sprint -> krnln_Core297_sprint
- krnln.Core298_write -> krnln_Core298_write
- krnln.Core299_say -> krnln_Core299_say
- krnln.Core300_GetWidth -> krnln_Core300_GetWidth
- krnln.Core301_GetHeight -> krnln_Core301_GetHeight
- krnln.Core302_DrawPic -> krnln_Core302_DrawPic
- krnln.Core303_GetPicWidth -> krnln_Core303_GetPicWidth
- krnln.Core304_GetPicHeight -> krnln_Core304_GetPicHeight
- krnln.Core305_copy -> krnln_Core305_copy
- krnln.Core336_MutiUser -> krnln_Core336_MutiUser
- krnln.Core337_GetErrCode -> krnln_Core337_GetErrCode
- krnln.Core338_GetErrMsg -> krnln_Core338_GetErrMsg
- krnln.Core340_use -> krnln_Core340_use
- krnln.Core341_ruse -> krnln_Core341_ruse
- krnln.Core342_select -> krnln_Core342_select
- krnln.Core343_dbf -> krnln_Core343_dbf
- krnln.Core344_CloseDBF -> krnln_Core344_CloseDBF
- krnln.Core345_CloseAll -> krnln_Core345_CloseAll
- krnln.Core346_GetDBF -> krnln_Core346_GetDBF
- krnln.Core347_used -> krnln_Core347_used
- krnln.Core348_RecCount -> krnln_Core348_RecCount
- krnln.Core349_DateCreated -> krnln_Core349_DateCreated
- krnln.Core350_FCount -> krnln_Core350_FCount
- krnln.Core351_GetFieldName -> krnln_Core351_GetFieldName
- krnln.Core352_ModiFieldName -> krnln_Core352_ModiFieldName
- krnln.Core353_GetFieldType -> krnln_Core353_GetFieldType
- krnln.Core354_FSize -> krnln_Core354_FSize
- krnln.Core355_CreateIndex -> krnln_Core355_CreateIndex
- krnln.Core356_SetIndexTo -> krnln_Core356_SetIndexTo
- krnln.Core357_ndx -> krnln_Core357_ndx
- krnln.Core358_reindex -> krnln_Core358_reindex
- krnln.Core359_GetIndexCount -> krnln_Core359_GetIndexCount
- krnln.Core360_GetIndexName -> krnln_Core360_GetIndexName
- krnln.Core362_SetLockTimeout -> krnln_Core362_SetLockTimeout
- krnln.Core363_LockDBF -> krnln_Core363_LockDBF
- krnln.Core364_UnlockDBF -> krnln_Core364_UnlockDBF
- krnln.Core365_LockCount -> krnln_Core365_LockCount
- krnln.Core366_UnlockCount -> krnln_Core366_UnlockCount
- krnln.Core367_LockRec -> krnln_Core367_LockRec

## 自动桩命令（前 120）

- 无
