// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chainId, chikyuGenesis, rpcUrl, validateDeployment } from '../app/src/order.js'
import { verifyProtocol } from '../app/src/protocol.js'
import { treasuryAbi } from '../app/src/treasury.js'
import { verifyTransactions } from './generate-deployment.mjs'

const { createPublicClient, getAddress, http, keccak256, parseAbi, parseEventLogs, zeroAddress } =
  createRequire(new URL('../app/package.json', import.meta.url))('viem')
const root = fileURLToPath(new URL('../', import.meta.url))
const wrapped = getAddress('0x5300000000000000000000000000000000000004')
const releasePath = resolve(root, 'deployments/puppy-treasury.json')
const appPath = resolve(root, 'app/public/puppy-treasury.json')
const legacyPath = resolve(root, 'deployments/dogeos-testnet.json')
const fields = [
  'signer',
  'legacyRouter',
  'proposer',
  'timelock',
  'token',
  'treasury',
  'budget',
  'inventory',
  'factory',
  'router',
  'voter',
  'escrow',
  'distributor',
  'pool',
  'gauge',
  'feed'
]
const launchEvents = parseAbi([
  'event Launched(address indexed token,address indexed pool,address indexed router,uint256 seedDoge,uint256 lp)'
])
const policyAbi = parseAbi([
  'function getOwners() view returns (address[])',
  'function governor() view returns (address)',
  'function epochGovernor() view returns (address)',
  'function emergencyCouncil() view returns (address)',
  'function team() view returns (address)',
  'function feeManager() view returns (address)',
  'function pauser() view returns (address)'
])
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
async function optional(path) {
  try {
    return await readJson(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
async function save(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const next = path + '.' + randomUUID() + '.tmp'
  await writeFile(next, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
  await rename(next, path)
}
function validateAddresses(raw) {
  const a = Object.fromEntries(fields.map((key) => [key, getAddress(raw[key])]))
  assert(
    Object.values(a).every((value) => value !== zeroAddress),
    'Zero release address'
  )
  assert.equal(new Set(Object.values(a)).size, fields.length, 'Overlapping release addresses')
  return a
}
function manifest(a) {
  return {
    chainId,
    router: a.router,
    factory: a.factory,
    tokens: [
      { address: a.token, symbol: 'PUPPY', decimals: 18 },
      { address: wrapped, symbol: 'WDOGE', decimals: 18 }
    ],
    protocol: {
      pup: a.token,
      wrappedDoge: wrapped,
      voter: a.voter,
      votingEscrow: a.escrow,
      rewardsDistributor: a.distributor
    },
    pools: [{ address: a.pool, gauge: a.gauge, tokens: [a.token, wrapped], stable: false }],
    demoTokens: [],
    treasury: {
      address: a.treasury,
      legacyRouter: a.legacyRouter,
      budget: a.budget,
      inventory: a.inventory,
      timelock: a.timelock,
      proposer: a.proposer,
      launchFeed: a.feed,
      guardian: a.signer
    }
  }
}
async function registryRelease(a) {
  const legacy = await readJson(legacyPath)
  assert.equal(legacy.chainId, chainId)
  assert.equal(getAddress(legacy.contracts.router), a.legacyRouter, 'Original router differs')
  assert.equal(getAddress(legacy.contracts.wrappedDoge), wrapped)
  assert.equal(getAddress(legacy.admin), a.signer, 'Registry administrator differs')
  assert(legacy.transactions.length && legacy.verifiedAt.blockHash, 'Missing original release evidence')
}
async function inspect(client, a, blockNumber, transactions) {
  await verifyProtocol(client, validateDeployment(manifest(a)), blockNumber)
  const read = (address, abi, functionName, args = []) =>
    client.readContract({ address, abi, functionName, args, blockNumber })
  const admins = [
    [a.voter, 'governor'],
    [a.voter, 'epochGovernor'],
    [a.voter, 'emergencyCouncil'],
    [a.escrow, 'team'],
    [a.factory, 'feeManager'],
    [a.factory, 'pauser']
  ]
  for (const [target, fn] of admins)
    assert.equal(getAddress(await read(target, policyAbi, fn)), a.timelock, fn)
  const owners = (await read(a.proposer, policyAbi, 'getOwners')).map((a) => getAddress(a))
  const reserve = await read(a.treasury, treasuryAbi, 'reserve')
  const custody = await read(a.treasury, treasuryAbi, 'polCustody')
  const codeHashes = {}
  for (const [key, address] of Object.entries({ ...a, reserve, custody }).filter(([k]) => k !== 'signer')) {
    const code = await client.getCode({ address, blockNumber })
    assert(code && code !== '0x', 'Missing code at ' + key)
    codeHashes[key] = keccak256(code)
  }
  const candidates = transactions.filter((tx) => tx.to === a.treasury)
  const seeds = []
  for (const tx of candidates) {
    const receipt = await client.getTransactionReceipt({ hash: tx.hash })
    for (const event of parseEventLogs({
      abi: launchEvents,
      logs: receipt.logs.filter((log) => getAddress(log.address) === a.treasury)
    }))
      seeds.push({ tx, event })
  }
  assert.equal(seeds.length, 1, 'Missing or repeated bootstrap')
  const {
    tx,
    event: { args }
  } = seeds[0]
  assert.equal(getAddress(args.token), a.token)
  assert.equal(getAddress(args.pool), a.pool)
  assert.equal(getAddress(args.router), a.router)
  assert.equal(args.seedDoge, 5n * 10n ** 17n)
  assert(args.lp > 0n)
  return {
    owners,
    reserve: getAddress(reserve),
    custody: getAddress(custody),
    codeHashes,
    seed: { receipt: tx.hash, dogeWei: String(args.seedDoge), lpUnits: String(args.lp) }
  }
}
async function verifyEvidence(client, record) {
  assert.equal(record.chainId, chainId)
  const a = validateAddresses(record.addresses)
  const height = BigInt(record.verifiedAt.blockNumber)
  assert.equal((await client.getBlock({ blockNumber: height })).hash, record.verifiedAt.blockHash)
  assert(record.transactions.length > 0)
  for (const [i, tx] of record.transactions.entries()) {
    if (i) assert.equal(tx.nonce, record.transactions[i - 1].nonce + 1, 'Nonce gap')
    const [r, t] = await Promise.all([
      client.getTransactionReceipt({ hash: tx.hash }),
      client.getTransaction({ hash: tx.hash })
    ])
    assert(r.status === 'success' && r.blockHash === tx.blockHash && Number(r.blockNumber) === tx.blockNumber)
    assert(t.blockHash === r.blockHash && t.nonce === tx.nonce && getAddress(t.from) === a.signer)
    assert.equal(t.to ? getAddress(t.to) : null, tx.to)
    assert.equal(keccak256(t.input), tx.inputHash)
    assert.equal(String(t.value), tx.valueWei)
  }
  assert.deepEqual(await inspect(client, a, height, record.transactions), record.policy)
}
const { values: v } = parseArgs({
  options: {
    addresses: { type: 'string', default: '.local/treasury-addresses.json' },
    broadcast: { type: 'string', default: 'broadcast/DeployPuppyTreasury.s.sol/6281971/run-latest.json' },
    hashes: { type: 'string' },
    'check-published': { type: 'boolean' },
    'require-live': { type: 'boolean' },
    'check-only': { type: 'boolean' },
    'preview-out': { type: 'string' },
    'rpc-url': { type: 'string' },
    publish: { type: 'boolean' }
  }
})
const client = createPublicClient({
  transport: http(v['rpc-url'] || rpcUrl, { batch: { wait: 10, batchSize: 6 }, retryCount: 3 })
})
async function network(publicOnly) {
  assert.equal(await client.getChainId(), chainId)
  if (publicOnly)
    assert.equal(
      (await client.getBlock({ blockNumber: 0n })).hash,
      chikyuGenesis,
      'Public Chikyū genesis mismatch'
    )
}
if (v['check-published'] || v['require-live']) {
  const [app, record] = await Promise.all([optional(appPath), optional(releasePath)])
  if (!app && !record && !v['require-live'])
    console.log('PUPPY has no published release. Its trading controls remain gated.')
  else {
    assert(app && record, 'Both PUPPY public release files are required')
    await network(true)
    await registryRelease(record.addresses)
    assert.deepEqual(app, manifest(validateAddresses(record.addresses)))
    await verifyEvidence(client, record)
    console.log('Verified published PUPPY treasury at block', record.verifiedAt.blockNumber)
  }
} else {
  assert(Boolean(v.publish) !== Boolean(v['check-only']), 'Choose --publish or --check-only')
  assert(!v['preview-out'] || v['check-only'], 'A preview requires --check-only')
  await network(v.publish)
  const a = validateAddresses(await readJson(v.addresses))
  const plan = await readJson(v.broadcast)
  if (v.publish) await registryRelease(a)
  const transactions = await verifyTransactions(
    client,
    plan,
    a.signer,
    v.hashes ? await readJson(v.hashes) : undefined
  )
  assert(
    transactions.every((tx, i) => !i || tx.nonce === transactions[i - 1].nonce + 1),
    'Nonconsecutive signing plan'
  )
  for (const [i, tx] of transactions.entries()) {
    const intent = plan.transactions[i].transaction
    tx.inputHash = keccak256(intent.input ?? intent.data)
    tx.valueWei = String(BigInt(intent.value ?? 0))
  }
  const block = await client.getBlock({ blockNumber: BigInt(transactions.at(-1).blockNumber) })
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const record = {
    chainId,
    revision,
    addresses: a,
    verifiedAt: {
      blockNumber: Number(block.number),
      blockHash: block.hash,
      timestamp: new Date(Number(block.timestamp) * 1000).toISOString()
    },
    transactions,
    policy: await inspect(client, a, block.number, transactions)
  }
  assert.equal(
    (await client.getBlock({ blockNumber: block.number })).hash,
    block.hash,
    'Verification block changed'
  )
  if (v['preview-out']) {
    const dest = resolve(v['preview-out'])
    assert(
      !dest.startsWith(resolve(root, 'app/public') + '/') &&
        !dest.startsWith(resolve(root, 'deployments') + '/'),
      'Keep rehearsal output private'
    )
    await save(dest, manifest(a))
  }
  if (v.publish) {
    assert.equal(
      execFileSync(
        'git',
        [
          'status',
          '--porcelain',
          '--',
          'src',
          'treasury/contracts',
          'vendor/aerodrome',
          'foundry.toml',
          'script/DeployPuppyTreasury.s.sol'
        ],
        { cwd: root, encoding: 'utf8' }
      ).trim(),
      '',
      'Commit exact release sources first'
    )
    const canonical = createPublicClient({ transport: http(rpcUrl) })
    assert.equal((await canonical.getBlock({ blockNumber: block.number })).hash, block.hash)
    const previous = await optional(releasePath)
    if (previous)
      assert.deepEqual(
        previous.transactions,
        record.transactions,
        'Refusing to replace a different published deployment'
      )
    await save(releasePath, record)
    await save(appPath, manifest(a))
  }
  console.log(
    'Verified',
    transactions.length,
    'PUPPY transactions, the 0.5 test DOGE seed, shared registry, governance and custody.',
    v.publish ? basename(releasePath) : 'Check only.'
  )
}
