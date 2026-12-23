// Jingyi exposes zero-based indices in a one-based numeric VARIANT array.
// The bridge already supports creating a SAFEARRAY and assigning elements.
export function selectedIndices(count:string,selected:string):string {
  return `.局部变量 选项, 整数型, , "0"
.局部变量 序号, 整数型
.局部变量 结果, 变体型
.计次循环首 (${count}, 序号)
    .如果真 (${selected})
        加入成员 (选项, 序号 - 1)
    .如果真结束
.计次循环尾 ()
结果.创建数组 (1, 取数组成员数 (选项))
.计次循环首 (取数组成员数 (选项), 序号)
    结果.赋值 (选项[序号], 序号)
.计次循环尾 ()
返回 (结果)`
}
