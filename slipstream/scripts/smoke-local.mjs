// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPublicClient, createWalletClient, defineChain, erc20Abi, http, parseAbi, parseEther } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const [legacyFile, slipstreamFile] = process.argv.slice(2)
const keyFile = process.env.SLIPSTREAM_PRIVATE_KEY_FILE
if (!legacyFile || !slipstreamFile || !keyFile) {
  throw new Error('Supply the legacy and Slipstream JSON files and set SLIPSTREAM_PRIVATE_KEY_FILE to the local signer file')
}
const rpc = new URL(process.env.SLIPSTREAM_RPC_URL || 'http://127.0.0.1:8545')
if (rpc.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(rpc.hostname) || rpc.username || rpc.password) {
  throw new Error('The smoke test requires a direct loopback Anvil RPC URL')
}
const chain = defineChain({
  id: 6281971,
  name: 'Local DogeOS',
  nativeCurrency: { name: 'DOGE', symbol: 'DOGE', decimals: 18 },
  rpcUrls: { default: { http: [rpc.href] } },
})
const transport = http(rpc.href, { fetchOptions: { redirect: 'error' } })
const client = createPublicClient({ chain, transport })
const [chainId, version] = await Promise.all([client.getChainId(), client.request({ method: 'web3_clientVersion' })])
if (chainId !== chain.id || !/^anvil\//i.test(version)) {
  throw new Error('The smoke test requires Anvil with chain ID 6281971')
}
const key = readFileSync(keyFile, 'utf8').trim().replace(/^0x/, '')
if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new Error('The local signer file must contain one 32-byte private key')
const account = privateKeyToAccount(`0x${key}`)
const wallet = createWalletClient({ account, chain, transport })
const legacy = JSON.parse(readFileSync(legacyFile, 'utf8'))
const { contracts, deployer } = JSON.parse(readFileSync(slipstreamFile, 'utf8'))
assert.equal(deployer, account.address)
const { CLFactory: factory, NonfungiblePositionManager: manager, SwapRouter: router, QuoterV2: quoter } = contracts
const artifact = name => JSON.parse(readFileSync(new URL(`../artifacts/${name}.json`, import.meta.url), 'utf8')).abi
const factoryAbi = artifact('CLFactory')
const positionAbi = artifact('NonfungiblePositionManager')
const voterAbi = parseAbi(['function createGauge(address,address) returns (address)', 'function gauges(address) view returns (address)'])
const read = (address, abi, functionName, args = []) => client.readContract({ address, abi, functionName, args })
async function run(address, abi, functionName, args = [], value) {
  const { request, result } = await client.simulateContract({ account, address, abi, functionName, args, value })
  const hash = await wallet.writeContract(request)
  assert.equal((await client.waitForTransactionReceipt({ hash })).status, 'success', functionName)
  return result
}

const [token0, token1] = [legacy.pup, legacy.wrappedDoge].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
const tickSpacing = 100
const pool = await run(factory, factoryAbi, 'createPool', [token0, token1, tickSpacing, 2n ** 96n])
const gauge = await run(legacy.voter, voterAbi, 'createGauge', [factory, pool])
assert.equal(await read(legacy.voter, voterAbi, 'gauges', [pool]), gauge)
assert.equal(await read(pool, artifact('CLPool'), 'nft'), manager)
await run(legacy.wrappedDoge, parseAbi(['function deposit() payable']), 'deposit', [], parseEther('5'))
const liquidityAmount = parseEther('3')
for (const token of [token0, token1]) await run(token, erc20Abi, 'approve', [manager, liquidityAmount])
const deadline = (await client.getBlock()).timestamp + 600n
const [tokenId, liquidity] = await run(manager, positionAbi, 'mint', [{
  token0, token1, tickSpacing, tickLower: -1000, tickUpper: 1000, amount0Desired: liquidityAmount,
  amount1Desired: liquidityAmount, amount0Min: parseEther('2.9'), amount1Min: parseEther('2.9'),
  recipient: account.address, deadline, sqrtPriceX96: 0n,
}])
assert.ok(liquidity > 0n)
for (const [word, tick, expectedNet] of [[-1, -1000, liquidity], [0, 1000, -liquidity]]) {
  const populated = await read(contracts.PuppyTickLens, artifact('PuppyTickLens'), 'getPopulatedTicksInWord', [pool, word])
  assert.equal(populated.length, 1)
  assert.equal(populated[0].tick, tick)
  assert.equal(populated[0].liquidityGross, liquidity)
  assert.equal(populated[0].liquidityNet, expectedNet)
}
assert.deepEqual(await read(contracts.PuppyTickLens, artifact('PuppyTickLens'), 'getPopulatedTicksInWord', [pool, 1]), [])
const uri = await read(manager, positionAbi, 'tokenURI', [tokenId])
assert.equal(JSON.parse(decodeURIComponent(uri.split(',')[1])).name, `PuppySwap Position #${tokenId}`)
const amountIn = parseEther('0.02')
const swap = { tokenIn: token0, tokenOut: token1, amountIn, tickSpacing, sqrtPriceLimitX96: 0n }
const { result: [quote] } = await client.simulateContract({
  account, address: quoter, abi: artifact('QuoterV2'), functionName: 'quoteExactInputSingle', args: [swap],
})
await run(token0, erc20Abi, 'approve', [router, amountIn])
const out = await run(router, artifact('SwapRouter'), 'exactInputSingle', [{
  ...swap, recipient: account.address, deadline, amountOutMinimum: quote * 99n / 100n,
}])
assert.equal(out, quote)
const gaugeAbi = artifact('CLGauge')
await run(manager, positionAbi, 'approve', [gauge, tokenId])
await run(gauge, gaugeAbi, 'deposit', [tokenId])
assert.equal(await read(manager, positionAbi, 'ownerOf', [tokenId]), gauge)
await run(gauge, gaugeAbi, 'withdraw', [tokenId])
assert.equal(await read(manager, positionAbi, 'ownerOf', [tokenId]), account.address)
console.log('Local smoke passed: created and gauged a pool, minted an NFT with PuppySwap metadata, quoted and swapped, staked and withdrew.')
