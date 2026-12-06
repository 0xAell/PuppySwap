// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chainId, chikyuGenesis, explorer, rpcUrl, validateDeployment } from '../app/src/order.js'

const require = createRequire(new URL('../app/package.json', import.meta.url))
const { createPublicClient, getAddress, getCreate2Address, http, isAddress, isHash, parseAbi, zeroAddress } = require('viem')
const root = fileURLToPath(new URL('../', import.meta.url))
const upstreamRevision = 'a5fae2e87e490d6b10f133e28cc11bcc58c5346a'
const create2Deployer = getAddress('0x4e59b44847b379578588920ca78fbf26c0b4956c')
const coreKeys = [
  'pup', 'forwarder', 'poolImplementation', 'poolFactory', 'factoryRegistry', 'votingRewardsFactory',
  'gaugeFactory', 'managedRewardsFactory', 'votingEscrow', 'veArtProxy', 'rewardsDistributor', 'voter',
  'router', 'minter', 'airdropDistributor', 'protocolGovernor', 'epochGovernor',
]
const demoKeys = ['demoUsd', 'demoUsdc', 'pupDogePool', 'pupDogeGauge', 'stablePool', 'stableGauge']
const linkedLibraryNames = ['BalanceLogicLibrary', 'DelegationLogicLibrary']

function requireCheck(condition, message) {
  if (!condition) throw new Error(message)
}

function address(value, label) {
  requireCheck(typeof value === 'string' && isAddress(value) && value.toLowerCase() !== zeroAddress,
    `Invalid address for ${label}.`)
  return getAddress(value)
}

async function readJson(path) {
  return JSON.parse(await readFile(resolve(root, path), 'utf8'))
}

function parseAddresses(file) {
  const fields = file.contracts ?? file
  const deployer = address(file.deployer, 'deployer')
  const admin = address(file.admin, 'admin')
  const demoPresent = demoKeys.filter(key => fields[key] != null && String(fields[key]).toLowerCase() !== zeroAddress)
  requireCheck(demoPresent.length === 0 || demoPresent.length === demoKeys.length, 'Demo contract addresses are incomplete.')
  if (typeof file.seedDemo === 'boolean') {
    requireCheck(file.seedDemo === (demoPresent.length > 0), 'Demo contract addresses do not match the deployment configuration.')
  }
  const contracts = Object.fromEntries([...coreKeys, 'wrappedDoge', ...demoPresent]
    .map(key => [key, address(fields[key], key)]))
  requireCheck(new Set(Object.values(contracts)).size === Object.keys(contracts).length,
    'Deployment contract addresses must be distinct.')
  return { contracts, deployer, admin }
}

async function inBatches(items, check) {
  const results = []
  const batchSize = 4
  for (let start = 0; start < items.length; start += batchSize) {
    results.push(...await Promise.all(items.slice(start, start + batchSize).map(check)))
  }
  return results
}

export async function verifyTransactions(client, broadcast, deployer, submittedHashes) {
  requireCheck(broadcast.chain !== undefined && Number(broadcast.chain) === chainId, 'Forge broadcast targets a different chain.')
  requireCheck(Array.isArray(broadcast.transactions) && broadcast.transactions.length > 0, 'Forge broadcast has no transactions.')
  requireCheck(!broadcast.pending?.length, 'Forge broadcast still contains pending transactions.')
  if (submittedHashes !== undefined) {
    requireCheck(Array.isArray(submittedHashes) && submittedHashes.length === broadcast.transactions.length,
      'Submitted hashes must match the Forge transaction list in order.')
  }
  const hashes = broadcast.transactions.map((entry, index) => {
    const submitted = submittedHashes?.[index]
    if (entry.hash && submitted) requireCheck(entry.hash.toLowerCase() === String(submitted).toLowerCase(),
      'A submitted transaction hash differs from the Forge broadcast.')
    return entry.hash ?? submitted
  })
  requireCheck(hashes.every(isHash) && new Set(hashes.map(hash => hash.toLowerCase())).size === hashes.length,
    'Forge broadcast contains missing or repeated transaction hashes.')
  const entries = broadcast.transactions.map((entry, index) => ({ ...entry, hash: hashes[index] }))
  const transactions = await inBatches(entries, async entry => {
    const { hash, transaction: expected, contractAddress, transactionType } = entry
    requireCheck(expected?.nonce !== undefined && address(expected.from, `sender for ${hash}`) === deployer,
      `Forge transaction does not match the deployment sender and nonce for ${hash}.`)
    const [receipt, transaction] = await Promise.all([
      client.getTransactionReceipt({ hash }), client.getTransaction({ hash }),
    ])
    requireCheck(receipt.status === 'success' && receipt.blockNumber !== null && receipt.blockHash,
      `Deployment transaction ${hash} did not succeed.`)
    requireCheck(receipt.transactionHash === hash.toLowerCase() && transaction.hash === receipt.transactionHash &&
      transaction.blockHash === receipt.blockHash && getAddress(transaction.from) === deployer &&
      Number(expected.nonce) === transaction.nonce,
    `On-chain transaction does not match the Forge broadcast for ${hash}.`)
    const destination = transaction.to ? getAddress(transaction.to) : null
    const expectedInput = expected.input ?? expected.data
    requireCheck(destination === (expected.to ? getAddress(expected.to) : null) &&
      (typeof expectedInput === 'string' && transaction.input === expectedInput.toLowerCase()) &&
      transaction.value === BigInt(expected.value ?? 0),
    `On-chain transaction destination or input differs for ${hash}.`)
    let created = receipt.contractAddress ? getAddress(receipt.contractAddress) : null
    if (transactionType === 'CREATE2') {
      requireCheck(!created && destination === create2Deployer && transaction.input.length > 66,
        `Unsupported CREATE2 deployment transaction ${hash}.`)
      created = getCreate2Address({ from: destination, salt: transaction.input.slice(0, 66),
        bytecode: `0x${transaction.input.slice(66)}` })
    }
    if (created) requireCheck(address(contractAddress, `creation address for ${hash}`) === created,
      `On-chain contract creation address differs for ${hash}.`)
    return {
      hash: receipt.transactionHash,
      status: receipt.status,
      nonce: transaction.nonce,
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      to: destination,
      contractAddress: created,
      ...(transactionType === 'CREATE2' ? { creationType: 'CREATE2' } : {}),
    }
  })
  requireCheck(transactions.every((tx, index) => index === 0 || tx.nonce > transactions[index - 1].nonce),
    'Forge transaction nonces are out of order.')
  return transactions
}

function parseLibraries(broadcast) {
  requireCheck(Array.isArray(broadcast.libraries), 'Forge broadcast does not list its linked libraries.')
  const libraries = Object.fromEntries(broadcast.libraries.map(entry => {
    const [, name, libraryAddress] = /^vendor\/aerodrome\/contracts\/libraries\/[A-Za-z]+\.sol:([A-Za-z]+):(0x[0-9a-fA-F]+)$/.exec(entry) ?? []
    requireCheck(linkedLibraryNames.includes(name), 'Forge broadcast has an unexpected linked library.')
    return [name, address(libraryAddress, name)]
  }))
  requireCheck(Object.keys(libraries).length === linkedLibraryNames.length &&
    broadcast.libraries.length === linkedLibraryNames.length && new Set(Object.values(libraries)).size === linkedLibraryNames.length,
  'Forge broadcast requires two distinct linked libraries.')
  return libraries
}

function readAt(client, blockNumber) {
  return (contract, signature, args = []) => {
    const abi = parseAbi([`function ${signature}`])
    return client.readContract({ address: contract, abi, functionName: abi[0].name, args, blockNumber })
  }
}

async function verifyContracts(client, blockNumber, contracts, libraries, transactions) {
  const transactionCreations = new Set(transactions.map(tx => tx.contractAddress))
  const directCreatedKeys = [...coreKeys, ...['demoUsd', 'demoUsdc'].filter(key => contracts[key])]
  requireCheck(directCreatedKeys.every(key => transactionCreations.has(contracts[key])),
    'Some expected contracts are missing from successful CREATE receipts.')
  const libraryAddresses = Object.values(libraries)
  requireCheck(transactions.every(tx => tx.creationType !== 'CREATE2' || libraryAddresses.includes(tx.contractAddress)),
    'A CREATE2 transaction does not correspond to a linked library.')
  await inBatches([...Object.entries(contracts), ...Object.entries(libraries)], async ([name, contract]) => {
    const code = await client.getBytecode({ address: contract, blockNumber })
    requireCheck(code && code !== '0x', `No contract bytecode for ${name}.`)
  })

  const read = readAt(client, blockNumber)
  const checks = [
    ['router', 'defaultFactory', 'poolFactory'], ['router', 'factoryRegistry', 'factoryRegistry'],
    ['router', 'voter', 'voter'], ['router', 'weth', 'wrappedDoge'],
    ['poolFactory', 'implementation', 'poolImplementation'], ['poolFactory', 'voter', 'voter'],
    ['factoryRegistry', 'fallbackPoolFactory', 'poolFactory'], ['factoryRegistry', 'managedRewardsFactory', 'managedRewardsFactory'],
    ['votingEscrow', 'token', 'pup'], ['votingEscrow', 'voter', 'voter'], ['votingEscrow', 'forwarder', 'forwarder'],
    ['votingEscrow', 'factoryRegistry', 'factoryRegistry'], ['votingEscrow', 'distributor', 'rewardsDistributor'],
    ['votingEscrow', 'artProxy', 'veArtProxy'], ['veArtProxy', 've', 'votingEscrow'],
    ['voter', 've', 'votingEscrow'], ['voter', 'minter', 'minter'], ['voter', 'epochGovernor', 'epochGovernor'],
    ['pup', 'minter', 'minter'], ['rewardsDistributor', 'minter', 'minter'],
    ['minter', 'aero', 'pup'], ['minter', 'voter', 'voter'], ['minter', 'rewardsDistributor', 'rewardsDistributor'],
  ]
  await inBatches(checks, async ([contract, getter, expected]) => {
    requireCheck(await read(contracts[contract], `${getter}() view returns (address)`) === contracts[expected],
      `Unexpected wiring for ${contract}.${getter}.`)
  })
  const [votingRewardsFactory, gaugeFactory] = await read(contracts.factoryRegistry,
    'factoriesToPoolFactory(address poolFactory) view returns (address, address)', [contracts.poolFactory])
  requireCheck(votingRewardsFactory === contracts.votingRewardsFactory && gaugeFactory === contracts.gaugeFactory,
    'The default pool factory has incorrect rewards or gauge wiring.')
  requireCheck(await read(contracts.minter, 'initialized() view returns (bool)'), 'Minter has not been initialized.')
  requireCheck(await read(contracts.minter, 'teamRate() view returns (uint256)') === 0n, 'Minter has an unexpected team rate.')
  requireCheck(!await read(contracts.poolFactory, 'isPaused() view returns (bool)'), 'The default pool factory is paused.')

  const demo = contracts.demoUsd ? [
    ['pup', 'wrappedDoge', false, 'pupDogePool', 'pupDogeGauge'],
    ['demoUsd', 'demoUsdc', true, 'stablePool', 'stableGauge'],
  ] : []
  return inBatches(demo, async ([tokenA, tokenB, stable, pool, gauge]) => {
    const [poolOnChain, gaugeOnChain, alive, reserves] = await Promise.all([
      read(contracts.poolFactory, 'getPool(address tokenA, address tokenB, bool stable) view returns (address)',
        [contracts[tokenA], contracts[tokenB], stable]),
      read(contracts.voter, 'gauges(address pool) view returns (address)', [contracts[pool]]),
      read(contracts.voter, 'isAlive(address gauge) view returns (bool)', [contracts[gauge]]),
      read(contracts[pool], 'getReserves() view returns (uint256, uint256, uint256)'),
    ])
    requireCheck(poolOnChain === contracts[pool] && gaugeOnChain === contracts[gauge] && alive &&
      reserves[0] > 0n && reserves[1] > 0n, `Invalid or unseeded demo pool ${pool}.`)
    return { address: contracts[pool], gauge: contracts[gauge], stable, tokens: [contracts[tokenA], contracts[tokenB]] }
  })
}

async function verifyRoles(client, blockNumber, { contracts, deployer, admin }) {
  const read = readAt(client, blockNumber)
  const directRoles = [
    ['voter', 'governor'], ['voter', 'emergencyCouncil'], ['votingEscrow', 'team'], ['votingEscrow', 'allowedManager'],
    ['poolFactory', 'feeManager'], ['poolFactory', 'pauser'], ['factoryRegistry', 'owner'], ['airdropDistributor', 'owner'],
  ]
  const twoStepRoles = [['minter', 'team', 'pendingTeam'], ['protocolGovernor', 'vetoer', 'pendingVetoer']]
  const roles = await inBatches([...directRoles, ...twoStepRoles], async ([contract, getter, pendingGetter]) => {
    const holder = await read(contracts[contract], `${getter}() view returns (address)`)
    const pending = pendingGetter ? await read(contracts[contract], `${pendingGetter}() view returns (address)`) : zeroAddress
    if (holder === admin && pending === zeroAddress) {
      return [`${contract}.${getter}`, { holder, status: 'confirmed' }]
    }
    requireCheck(pendingGetter && deployer !== admin && holder === deployer && pending === admin,
      `Unexpected authority for ${contract}.${getter}.`)
    return [`${contract}.${getter}`, { holder, pending, status: 'awaiting-admin-acceptance' }]
  })
  return Object.fromEntries(roles)
}

async function sourceRecord() {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const pin = git(['-C', 'vendor/aerodrome', 'rev-parse', 'HEAD'])
  requireCheck(pin === upstreamRevision && !git(['-C', 'vendor/aerodrome', 'status', '--porcelain']),
    'The upstream source must match the clean, licensed pin.')
  const sourceFiles = ['foundry.toml', 'script/DeployPuppySwap.s.sol', ...(await readdir(resolve(root, 'src')))
    .filter(file => file.endsWith('.sol')).sort().map(file => `src/${file}`)]
  const sourceSha256 = Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file,
    createHash('sha256').update(await readFile(resolve(root, file))).digest('hex'),
  ])))
  let revision = null
  try {
    if (!git(['status', '--porcelain', '--', 'vendor/aerodrome', ...sourceFiles])) revision = git(['rev-parse', 'HEAD'])
  } catch (error) {
    if (error.status !== 128) throw error
  }
  return {
    repository: 'https://github.com/0xAell/PuppySwap',
    revision,
    upstream: { repository: 'https://github.com/aerodrome-finance/contracts', revision: pin },
    sha256: sourceSha256,
  }
}

async function publish(record, manifest) {
  const files = [
    ['deployments/dogeos-testnet.json', record],
    ['app/public/deployment.json', manifest],
  ].map(([path, value]) => {
    const destination = resolve(root, path)
    return { destination, temporary: `${destination}.${randomUUID()}.tmp`, value }
  })
  try {
    for (const { destination, temporary, value } of files) {
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' })
    }
    for (const { destination, temporary } of files) await rename(temporary, destination)
  } finally {
    await Promise.all(files.map(({ temporary }) => rm(temporary, { force: true })))
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    addresses: { type: 'string', default: '.local/deployment-addresses.json' },
    broadcast: { type: 'string', default: `broadcast/DeployPuppySwap.s.sol/${chainId}/run-latest.json` },
    hashes: { type: 'string' },
    'rpc-url': { type: 'string' },
    'check-only': { type: 'boolean' },
  } })
  const [broadcast, addresses, source, submittedHashes] = await Promise.all([
    readJson(values.broadcast), readJson(values.addresses).then(parseAddresses), sourceRecord(),
    values.hashes ? readJson(values.hashes) : undefined,
  ])
  const client = createPublicClient({ transport: http(values['rpc-url'] ?? process.env.DOGEOS_RPC_URL ?? rpcUrl,
    { timeout: 15_000, retryCount: 2 }) })
  requireCheck(await client.getChainId() === chainId, 'The RPC is not on DogeOS Chikyū.')
  if (!values['check-only']) {
    requireCheck((await client.getBlock({blockNumber:0n})).hash === chikyuGenesis, 'Only public Chikyū deployments may be published.')
  }
  const libraries = parseLibraries(broadcast)
  const transactions = await verifyTransactions(client, broadcast, addresses.deployer, submittedHashes)
  const block = await client.getBlock({ blockTag: 'latest' })
  requireCheck(block.hash && block.number >= BigInt(transactions.at(-1).blockNumber), 'RPC verification block is stale.')
  const { contracts } = addresses
  const pools = await verifyContracts(client, block.number, contracts, libraries, transactions)
  const roles = await verifyRoles(client, block.number, addresses)
  const read = readAt(client, block.number)
  const tokens = await inBatches(['pup', 'wrappedDoge', 'demoUsd', 'demoUsdc'].filter(key => contracts[key]), async key => {
    const [symbol, decimals] = await Promise.all([
      read(contracts[key], 'symbol() view returns (string)'),
      read(contracts[key], 'decimals() view returns (uint8)'),
    ])
    return { address: contracts[key], symbol, decimals }
  })
  const protocol = Object.fromEntries(['pup', 'wrappedDoge', 'voter', 'votingEscrow', 'rewardsDistributor'].map(key => [key, contracts[key]]))
  const demoTokens = [contracts.demoUsd, contracts.demoUsdc].filter(Boolean)
  const manifest = { chainId, router: contracts.router, factory: contracts.poolFactory, tokens, protocol, pools, demoTokens }
  validateDeployment(manifest)
  requireCheck((await client.getBlock({ blockNumber: block.number })).hash === block.hash,
    'The verification block changed. Rerun after the chain settles.')
  const record = {
    chainId,
    network: 'DogeOS Chikyū Testnet',
    explorer,
    source,
    deployer: addresses.deployer,
    admin: addresses.admin,
    verifiedAt: { blockNumber: Number(block.number), blockHash: block.hash, timestamp: new Date(Number(block.timestamp) * 1000).toISOString() },
    contracts,
    libraries,
    tokens,
    pools,
    roles,
    transactions,
  }
  if (!values['check-only']) {
    const canonical = createPublicClient({ transport:http(rpcUrl,{timeout:15000,retryCount:3}) })
    requireCheck((await canonical.getBlock({ blockNumber:block.number })).hash === block.hash,
      'The canonical public Chikyū RPC does not recognize the verification block.')
    await publish(record, manifest)
  }
  process.stdout.write(`Verified ${transactions.length} transactions and ${Object.keys(contracts).length} contract addresses.\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => {
  process.stderr.write(`${error.shortMessage ?? error.message}\n`)
  process.exitCode = 1
})
