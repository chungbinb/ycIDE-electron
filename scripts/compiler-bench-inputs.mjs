// Independent oracles for the runtime inputs. File length is read before timing.
export const dynamicCases = {
  动态数据分支(seed) {
    let high = 0
    for(let i=1;i<=500000;i++) {
      seed = (251 * seed + i) % 65521
      if(seed > 32760) high++
    }
    return 4 * high - 500000
  },
  动态递归计数(seed) {
    const counts = [1,1]
    for(let i=2;i<=26;i++) counts.push(counts[i-1]+counts[i-2]+1)
    let total = 0
    for(let i=1;i<=35;i++) total += counts[18+(i+seed)%9]
    return total
  },
  动态整数与分支(seed) {
    const count = 2000000 + seed
    return count + (seed % 2 ? 2 : 0)
  },
  动态双精度: seed => 1000000 * seed,
  动态递归调用(seed) {
    const fib = [0, 1]
    for (let i = 2; i <= 26; i++) fib.push(fib[i - 1] + fib[i - 2])
    let sum = 0
    for (let i = 1; i <= 35; i++) sum += fib[18 + (i + seed) % 9]
    return sum
  },
  动态数组读写(seed) {
    const table = Array(256).fill(0)
    let sum = 0
    for (let i = 1; i <= 1000000; i++) {
      const index = (i + seed) % 256
      table[index] = (index + 1) * 3
      sum += table[(index + 73) % 256]
    }
    return sum
  },
  动态排序(seed) {
    const values = Array.from({length:256}, (_,i) => ((i+1)*73+seed)%256+1)
    let inversions = 0
    for(let i=0;i<256;i++)for(let j=0;j<i;j++)if(values[j]>values[i])inversions++
    return 1256000 + inversions
  }
}
