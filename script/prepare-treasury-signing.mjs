// SPDX-License-Identifier: GPL-3.0-or-later
// Prepares an operator-owned signing page. No wallet connection or signature occurs here.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chainId, chikyuGenesis, rpcUrl } from '../app/src/order.js'

const { createPublicClient, getAddress, http, parseAbi } = createRequire(
  new URL('../app/package.json', import.meta.url)
)('viem')
const root = fileURLToPath(new URL('../', import.meta.url))
const { values } = parseArgs({
  options: {
    broadcast: {
      type: 'string',
      default: 'broadcast/DeployPuppyTreasury.s.sol/6281971/dry-run/run-latest.json'
    },
    addresses: { type: 'string', default: '.local/treasury-addresses.json' },
    'wallet-app': { type: 'string', default: '.local/wallet-app' }
  }
})
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const [plan, a, legacy] = await Promise.all([
  json(values.broadcast),
  json(values.addresses),
  json(resolve(root, 'deployments/dogeos-testnet.json'))
])
const walletApp = resolve(values['wallet-app'])
assert(walletApp.split(/[\\/]/).includes('.local'), 'Use a private .local wallet app directory')
const pkg = await json(resolve(walletApp, 'package.json'))
assert(
  pkg.dependencies?.['@dogeos/dogeos-sdk'] && pkg.dependencies?.react,
  'Use the local PuppySwap DogeOS wallet app'
)
const clientId = process.env.VITE_DOGEOS_CLIENT_ID
assert(
  clientId && /^[\w-]{12,240}$/.test(clientId),
  'Set the DogeOS application’s public VITE_DOGEOS_CLIENT_ID'
)
const wallet = getAddress(a.signer)
assert.equal(getAddress(legacy.contracts.router), getAddress(a.legacyRouter))
assert.equal(getAddress(legacy.admin), wallet)
const rpc = createPublicClient({ transport: http(rpcUrl) })
assert.equal(await rpc.getChainId(), chainId)
assert.equal((await rpc.getBlock({ blockNumber: 0n })).hash, chikyuGenesis)
assert.equal(
  (await rpc.getBlock({ blockNumber: BigInt(legacy.verifiedAt.blockNumber) })).hash,
  legacy.verifiedAt.blockHash
)
const abi = parseAbi([
  'function factoryRegistry() view returns(address)',
  'function owner() view returns(address)'
])
const registry = await rpc.readContract({ address: a.legacyRouter, abi, functionName: 'factoryRegistry' })
assert.equal(getAddress(await rpc.readContract({ address: registry, abi, functionName: 'owner' })), wallet)
assert.equal(Number(plan.chain), chainId)
const transactions = plan.transactions.map((entry) => {
  const t = entry.transaction,
    data = t.input ?? t.data
  assert.equal(getAddress(t.from), wallet)
  assert(typeof data === 'string' && /^0x[0-9a-f]+$/i.test(data), 'Missing transaction data')
  return {
    nonce: Number(BigInt(t.nonce)),
    to: t.to ? getAddress(t.to) : null,
    value: '0x' + BigInt(t.value ?? 0).toString(16),
    data,
    label:
      (entry.contractName || (t.to ? 'Contract' : 'Create contract')) +
      (entry.function ? ' · ' + entry.function : ' · deployment')
  }
})
assert(
  transactions.length && transactions.every((t, i) => !i || t.nonce === transactions[i - 1].nonce + 1),
  'Unexpected nonce sequence'
)
const [pending, latest] = await Promise.all(
  ['pending', 'latest'].map((blockTag) => rpc.getTransactionCount({ address: wallet, blockTag }))
)
assert.equal(latest, pending, 'Another transaction is pending')
assert.equal(transactions[0].nonce, latest, 'Re-simulate from the current project nonce')
assert.equal(
  transactions.reduce((sum, t) => sum + BigInt(t.value), 0n),
  500000000000000000n,
  'Unexpected native value'
)
const funded = transactions.filter((t) => BigInt(t.value) > 0n)
assert.equal(funded.length, 1)
assert.equal(funded[0].to, getAddress(a.treasury))
const bytes =
  JSON.stringify({ chainId, genesis: chikyuGenesis, wallet, addresses: a, transactions }, null, 2) + '\n'
const digest = createHash('sha256').update(bytes).digest('hex')
const dir = resolve(walletApp, 'public', 'puppy-treasury')
await mkdir(dir, { recursive: true })
await writeFile(resolve(dir, digest + '.json'), bytes)
await copyFile(
  new URL('./treasury-signer.jsx', import.meta.url),
  resolve(walletApp, 'puppy-treasury-signer.jsx')
)
const html =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PUPPY treasury signing</title><style>body{max-width:50rem;margin:6vh auto;padding:1rem;background:#161621;color:#f4f4f6;font:16px/1.55 system-ui}button{padding:.65rem 1rem;margin:.45rem .45rem .45rem 0}code,pre,p{overflow-wrap:anywhere;white-space:pre-wrap}</style><main id="root" data-plan="' +
  digest +
  '" data-client="' +
  clientId +
  '"></main><script type="module" src="/puppy-treasury-signer.jsx"></script></html>'
const filename = 'treasury-' + digest.slice(0, 12) + '.html'
await writeFile(resolve(walletApp, filename), html)
console.log(
  'Ready for individual wallet approvals at http://127.0.0.1:5173/' +
    filename +
    '\nPlan SHA-256 ' +
    digest +
    '\n' +
    transactions.length +
    ' transactions, 0.5 test DOGE plus gas.'
)
