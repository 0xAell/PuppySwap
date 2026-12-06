// SPDX-License-Identifier: GPL-3.0-or-later
// A bounded maintenance pass. Simulation is the default. The onchain contracts determine every recipient.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import { chainId, chikyuGenesis, rpcUrl, validateDeployment } from '../app/src/order.js'
import { verifyProtocol } from '../app/src/protocol.js'
import { reserveAbi, treasuryAbi } from '../app/src/treasury.js'

const { createPublicClient, encodeFunctionData, erc20Abi, getAddress, http, zeroAddress } = createRequire(
  new URL('../app/package.json', import.meta.url)
)('viem')
const { values } = parseArgs({
  options: {
    send: { type: 'boolean' },
    account: { type: 'string' },
    from: { type: 'string' },
    'password-file': { type: 'string' }
  }
})
const config = validateDeployment(
  JSON.parse(await readFile(new URL('../app/public/puppy-treasury.json', import.meta.url), 'utf8'))
)
const record = JSON.parse(
  await readFile(new URL('../deployments/puppy-treasury.json', import.meta.url), 'utf8')
)
const rpc = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 })
assert.equal(await rpc.getChainId(), chainId)
assert.equal((await rpc.getBlock({ blockNumber: 0n })).hash, chikyuGenesis)
assert.equal(
  (await rpc.getBlock({ blockNumber: BigInt(record.verifiedAt.blockNumber) })).hash,
  record.verifiedAt.blockHash
)
const t = config.treasury,
  p = config.protocol
assert.equal(t.address, getAddress(record.addresses.treasury))
assert.equal(p.pup, getAddress(record.addresses.token))
await verifyProtocol(rpc, config)
const from = values.from ? getAddress(values.from) : zeroAddress
if (values.send)
  assert(values.account && values.from, 'Sending needs a funded operator --from and local cast --account')
const read = (address, abi, functionName, args = []) => rpc.readContract({ address, abi, functionName, args })
async function attempt(name, args) {
  try {
    await rpc.simulateContract({
      address: t.address,
      abi: treasuryAbi,
      functionName: name,
      args,
      account: from
    })
  } catch (error) {
    console.log(name, 'deferred:', error.shortMessage ?? error.message)
    return
  }
  if (!values.send) {
    console.log(name, 'ready at current state')
    return
  }
  const payload = encodeFunctionData({ abi: treasuryAbi, functionName: name, args })
  const command = [
    'send',
    t.address,
    '--data',
    payload,
    '--account',
    values.account,
    '--from',
    from,
    '--rpc-url',
    rpcUrl,
    '--async'
  ]
  if (values['password-file']) command.push('--password-file', values['password-file'])
  const hash = execFileSync('cast', command, {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit']
  }).trim()
  assert(/^0x[\da-f]{64}$/i.test(hash), 'Unexpected wallet output')
  const receipt = await rpc.waitForTransactionReceipt({ hash, confirmations: 1 })
  assert.equal(receipt.status, 'success', name + ' ' + hash)
  console.log(name, hash)
}
const balance = (token, owner) => read(token, erc20Abi, 'balanceOf', [owner])
const pool = config.pools[0].address
const custody = await read(t.address, treasuryAbi, 'polCustody')
const claim = await rpc.simulateContract({
  address: pool,
  abi: [
    {
      type: 'function',
      name: 'claimFees',
      stateMutability: 'nonpayable',
      inputs: [],
      outputs: [{ type: 'uint256' }, { type: 'uint256' }]
    }
  ],
  functionName: 'claimFees',
  account: custody
})
if (claim.result.some((amount) => amount > 0n)) await attempt('claimPOLFees', [])
const backing = () => read(t.address, treasuryAbi, 'backing')
const [native, wrapped, initial] = await Promise.all([
  rpc.getBalance({ address: t.address }),
  balance(p.wrappedDoge, t.address),
  backing()
])
if (native + wrapped > initial[1]) await attempt('settle', [])
const [first, reserves, tokens] = await Promise.all([
  read(pool, reserveAbi, 'token0'),
  read(pool, reserveAbi, 'getReserves'),
  balance(p.pup, t.address)
])
const limit = (getAddress(first) === p.pup ? reserves[0] : reserves[1]) / 200n
const amount = tokens < limit ? tokens : limit
const deadline = async () => (await rpc.getBlock()).timestamp + 300n
if (amount > 0n) await attempt('convert', [p.pup, amount, await deadline()])
const staging = (await backing())[1]
if (staging > 0n) await attempt('addPOL', [staging, await deadline()])
console.log('Maintenance pass finished.')
