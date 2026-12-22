import assert from 'node:assert/strict'
import test from 'node:test'
import { quoteLiquidityOrder, tradeRequest, verifyProtocol, voteWindow, WEEK } from './protocol.js'
import { validateDeployment } from './order.js'

const addr = (n) => '0x' + n.toString(16).padStart(40, '0')
const [a, b, router, factory, voter, escrow, dist, pool, gauge] = Array.from({ length: 9 }, (_, i) => addr(i + 1))
const basic = {
  chainId: 6281971,
  router,
  factory,
  tokens: [
    { symbol: 'PUP', address: a, decimals: 18 },
    { symbol: 'WDOGE', address: b, decimals: 18 }
  ]
}
const market = { address: pool, gauge, stable: false, tokens: [a, b] }
const protocol = { pup: a, wrappedDoge: b, voter, votingEscrow: escrow, rewardsDistributor: dist }
const config = { ...basic, protocol, pools: [market], demoTokens: [] }
const baseOrder = {
  from: { address: a },
  to: { address: b },
  stable: false,
  rawA: 5n,
  rawB: 8n,
  minA: 4n,
  minB: 6n,
  minimum: 4n,
  route: []
}

test('router arguments keep ERC20 and native DOGE amounts in the correct order', () => {
  const tx = (kind, nativeIn, nativeOut) => tradeRequest({ ...baseOrder, kind, nativeIn, nativeOut }, a, 90n)
  assert.deepEqual(tx('liquidity', true, false), {
    functionName: 'addLiquidityETH',
    args: [b, false, 8n, 6n, 4n, a, 90n],
    value: 5n
  })
  assert.deepEqual(tx('liquidity', false, true), {
    functionName: 'addLiquidityETH',
    args: [a, false, 5n, 4n, 6n, a, 90n],
    value: 8n
  })
  assert.deepEqual(tx('swap', true, false), {
    functionName: 'swapExactETHForTokens',
    args: [4n, [], a, 90n],
    value: 5n
  })
  assert.deepEqual(tx('swap', false, true), { functionName: 'swapExactTokensForETH', args: [5n, 4n, [], a, 90n] })
  assert.equal(tx('liquidity', false, false).functionName, 'addLiquidity')
})
test('applies upstream epoch boundaries including the whitelisted final hour', () => {
  const start = 3000n * WEEK
  assert.ok(voteWindow(start + 3600n))
  assert.equal(voteWindow(start + 3601n), '')
  assert.ok(voteWindow(start + 7200n, start))
  assert.equal(voteWindow(start + WEEK - 3600n), '')
  assert.ok(voteWindow(start + WEEK - 3599n))
  assert.equal(voteWindow(start + WEEK - 1n, 0n, true), '')
})
test('binds gauges and tokens to the configured markets and isolates test faucets', () => {
  assert.equal(validateDeployment(config).pools.length, 1)
  assert.throws(() => validateDeployment({ ...config, demoTokens: [b] }))
  assert.throws(() => validateDeployment({ ...config, pools: [market, market] }))
  assert.throws(() => validateDeployment({ ...config, pools: [{ ...market, tokens: [a, addr(99)] }] }))
  assert.equal(validateDeployment(basic).protocol, undefined)
})
test('refuses a mismatched gauge before wallet actions become available', async () => {
  const answers = {
    defaultFactory: factory,
    weth: b,
    voter,
    ve: escrow,
    token: a,
    distributor: dist,
    getPool: pool,
    gauges: gauge,
    stakingToken: pool,
    rewardToken: a
  }
  const client = {
    getBlockNumber: async () => 42n,
    readContract: async ({ functionName, blockNumber }) => {
      assert.equal(blockNumber, 42n)
      return answers[functionName]
    }
  }
  await verifyProtocol(client, config)
  answers.gauges = addr(99)
  await assert.rejects(verifyProtocol(client, config), /gauges/)
})
test('native DOGE liquidity quotes match addLiquidityETH token-first rounding', async () => {
  const reserves = new Map([
    [b, 30_000_000_000_000_000_000n],
    [a, 1_000_000n]
  ])
  const totalSupply = 173_205_080_756n
  function mockQuoteAddLiquidity([tokenA, tokenB, , , amountADesired, amountBDesired]) {
    const reserveA = reserves.get(tokenA)
    const reserveB = reserves.get(tokenB)
    const amountBOptimal = (amountADesired * reserveB) / reserveA
    if (amountBOptimal <= amountBDesired) {
      const sharesA = (amountADesired * totalSupply) / reserveA
      const sharesB = (amountBOptimal * totalSupply) / reserveB
      return [amountADesired, amountBOptimal, sharesA < sharesB ? sharesA : sharesB]
    }
    const amountAOptimal = (amountBDesired * reserveA) / reserveB
    const sharesA = (amountAOptimal * totalSupply) / reserveA
    const sharesB = (amountBDesired * totalSupply) / reserveB
    return [amountAOptimal, amountBDesired, sharesA < sharesB ? sharesA : sharesB]
  }
  function mockAddLiquidityETH([token, , amountTokenDesired, amountTokenMin, amountETHMin], value) {
    const [amountToken, amountETH] = mockQuoteAddLiquidity([token, b, false, factory, amountTokenDesired, value])
    assert.ok(amountToken >= amountTokenMin, 'InsufficientAmountA')
    assert.ok(amountETH >= amountETHMin, 'InsufficientAmountB')
    return [amountToken, amountETH]
  }
  const rawA = 5_900_000_000_000_000n
  const rawB = (rawA * reserves.get(a)) / reserves.get(b)
  const quote = await quoteLiquidityOrder(async (args) => mockQuoteAddLiquidity(args), {
    from: { address: b },
    to: { address: a },
    stable: false,
    factory,
    rawA,
    rawB,
    bps: 30n,
    nativeIn: true
  })
  assert.equal(quote.useA, 5_880_000_000_000_000n)
  assert.equal(quote.useB, 196n)
  const request = tradeRequest(
    { from: { address: b }, to: { address: a }, stable: false, ...quote, nativeIn: true, nativeOut: false, kind: 'liquidity' },
    a,
    90n
  )
  const [usedToken, usedEth] = mockAddLiquidityETH(request.args, request.value)
  assert.equal(usedToken, quote.useB)
  assert.equal(usedEth, quote.useA)
})
