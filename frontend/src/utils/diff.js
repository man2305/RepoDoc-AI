function lcs(a, b) {
  const m = a.length
  const n = b.length

  if (m <= 200 && n <= 200) {
    const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
        }
      }
    }

    const result = []
    let i = m, j = n
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1]) {
        result.unshift({ type: 'unchanged', value: a[i - 1] })
        i--; j--
      } else if (dp[i - 1][j] > dp[i][j - 1]) {
        result.unshift({ type: 'removed', value: a[i - 1] })
        i--
      } else {
        result.unshift({ type: 'added', value: b[j - 1] })
        j--
      }
    }
    while (i > 0) { result.unshift({ type: 'removed', value: a[i - 1] }); i-- }
    while (j > 0) { result.unshift({ type: 'added', value: b[j - 1] }); j-- }
    return result
  }

  const bSet = new Map()
  b.forEach((line, idx) => {
    if (!bSet.has(line)) bSet.set(line, [])
    bSet.get(line).push(idx)
  })

  const result = []
  let ai = 0, bi = 0

  while (ai < m && bi < n) {
    if (a[ai] === b[bi]) {
      result.push({ type: 'unchanged', value: a[ai] })
      ai++; bi++
    } else {
      const bMatches = bSet.get(a[ai])
      if (bMatches) {
        const nextB = bMatches.find(idx => idx >= bi)
        if (nextB !== undefined && nextB - bi <= 3) {
          while (bi < nextB) {
            result.push({ type: 'added', value: b[bi] })
            bi++
          }
          continue
        }
      }
      result.push({ type: 'removed', value: a[ai] })
      ai++
    }
  }

  while (ai < m) { result.push({ type: 'removed', value: a[ai] }); ai++ }
  while (bi < n) { result.push({ type: 'added', value: b[bi] }); bi++ }

  return result
}

export function computeDiff(oldText, newText) {
  const oldLines = oldText.split('\n')
  const newLines = newText.split('\n')
  return lcs(oldLines, newLines)
}
