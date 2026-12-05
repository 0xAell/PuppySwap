import assert from 'node:assert/strict'
import test from 'node:test'
import { amountUnits, floorAfterSlippage, slippageBps, validateDeployment } from './order.js'

test('rejects amounts the token cannot represent exactly', () => {
  assert.equal(amountUnits('1.234567', 6), 1_234_567n)
  assert.equal(amountUnits('.12', 6), 120_000n)
  assert.throws(() => amountUnits('1.2345675', 6))
  assert.throws(() => amountUnits('0', 18))
  assert.throws(() => amountUnits('1e3', 18))
})

test('enforces a bounded slippage floor', () => {
  assert.equal(slippageBps('0.5'), 50n)
  assert.equal(floorAfterSlippage(20_000n, 50n), 19_900n)
  assert.throws(() => slippageBps('5.01'))
  assert.throws(() => slippageBps('0'))
  assert.throws(() => floorAfterSlippage(1n, 50n))
})

test('checks chain, token uniqueness and addresses in the manifest', () => {
  const a = '0x0000000000000000000000000000000000000001'
  const b = '0x0000000000000000000000000000000000000002'
  const tokens = [{ address: a, symbol: 'PTA', decimals: 18 }, { address: b, symbol: 'PTB', decimals: 6 }]
  const config = { router: a, factory: b, chainId: 6281971, tokens }
  assert.equal(validateDeployment(config).tokens[1].address, b)
  assert.throws(() => validateDeployment({ ...config, chainId: 1 }))
  assert.throws(() => validateDeployment({ ...config, tokens: [tokens[0], tokens[0]] }))
})
