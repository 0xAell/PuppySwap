// SPDX-License-Identifier: GPL-3.0-or-later
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chainId, rpcUrl } from '../app/src/order.js'

const { createPublicClient, http } = createRequire(new URL('../app/package.json', import.meta.url))('viem')
const { values } = parseArgs({
  options: {
    broadcast: { type: 'string' },
    'from-block': { type: 'string' },
    output: { type: 'string', default: '.local/submitted-hashes.json' },
    'rpc-url': { type: 'string', default: rpcUrl }
  }
})
if (!values.broadcast || !/^\d+$/.test(values['from-block'] ?? ''))
  throw Error('Supply --broadcast FILE and --from-block N at or before the first expected transaction.')
const plan = JSON.parse(await readFile(values.broadcast, 'utf8'))
if (Number(plan.chain) !== chainId || !plan.transactions?.length)
  throw Error('Expected a Chikyū Forge deployment.')
const client = createPublicClient({ transport: http(values['rpc-url'], { retryCount: 5, retryDelay: 900 }) })
if ((await client.getChainId()) !== chainId) throw Error('Unexpected chain.')
const first = BigInt(values['from-block']),
  head = await client.getBlockNumber()
if (first > head) throw Error('Start block is beyond the current head.')
const sender = plan.transactions[0].transaction.from.toLowerCase()
const counts = new Map(),
  blocks = new Map()
async function count(blockNumber) {
  if (!counts.has(blockNumber))
    counts.set(blockNumber, await client.getTransactionCount({ address: sender, blockNumber }))
  return counts.get(blockNumber)
}
const latestNonce = await count(head)
const hashes = []
let low = first
for (const entry of plan.transactions) {
  const t = entry.transaction,
    nonce = Number(t.nonce)
  if (t.from.toLowerCase() !== sender) throw Error('The plan contains more than one sender.')
  if (nonce >= latestNonce) break
  let high = head
  while (low < high) {
    const middle = (low + high) / 2n
    if ((await count(middle)) > nonce) high = middle
    else low = middle + 1n
  }
  if (!blocks.has(low)) blocks.set(low, await client.getBlock({ blockNumber: low, includeTransactions: true }))
  const actual = blocks.get(low).transactions.find((tx) => tx.from.toLowerCase() === sender && tx.nonce === nonce)
  if (
    !actual ||
    actual.input.toLowerCase() !== (t.input ?? t.data).toLowerCase() ||
    actual.value !== BigInt(t.value ?? 0) ||
    (actual.to?.toLowerCase() ?? null) !== (t.to?.toLowerCase() ?? null)
  )
    throw Error('Onchain transaction differs at nonce ' + nonce + '. Check the starting block and signed plan.')
  const receipt = await client.getTransactionReceipt({ hash: actual.hash })
  if (receipt.status !== 'success' || receipt.blockHash !== actual.blockHash)
    throw Error('Transaction failed or the chain reorganized at nonce ' + nonce)
  hashes.push(actual.hash)
}
const output = resolve(values.output)
await mkdir(dirname(output), { recursive: true })
await writeFile(output + '.tmp', JSON.stringify(hashes, null, 2) + '\n')
await rename(output + '.tmp', output)
console.log(
  'Matched ' +
    hashes.length +
    ' of ' +
    plan.transactions.length +
    ' successful transactions through block ' +
    head +
    '.'
)
