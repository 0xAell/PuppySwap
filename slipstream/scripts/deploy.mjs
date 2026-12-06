// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createPublicClient, createWalletClient, defineChain, encodeDeployData, getAddress, http,
  parseAbi, zeroAddress,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const chain = defineChain({
  id: 6281971,
  name: 'DogeOS Chikyū Testnet',
  nativeCurrency: { name: 'Dogecoin', symbol: 'DOGE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.dogeos.com/'] } },
  testnet: true,
})
const registryAbi = parseAbi([
  'function owner() view returns (address)',
  'function factoriesToPoolFactory(address) view returns (address,address)',
  'function isPoolFactoryApproved(address) view returns (bool)',
  'function approve(address poolFactory,address votingRewardsFactory,address gaugeFactory)',
])
const voterAbi = parseAbi(['function factoryRegistry() view returns (address)'])
const args = process.argv.slice(2)
const broadcast = args.includes('--broadcast')
const files = args.filter(arg => !arg.startsWith('--'))
if (files.length !== 2 || args.some(arg => arg.startsWith('--') && arg !== '--broadcast')) {
  throw new Error('Usage: npm run deploy -- LEGACY-ADDRESSES.json SLIPSTREAM-ADDRESSES.json [--broadcast]')
}
const [legacyFile, stateFile] = files.map(arg => resolve(arg))
if (legacyFile === stateFile) throw new Error('Choose a separate output file for Slipstream addresses')
const readJson = file => JSON.parse(readFileSync(file, 'utf8'))
const rpc = process.env.SLIPSTREAM_RPC_URL || chain.rpcUrls.default.http[0]
const client = createPublicClient({ chain, transport: http(rpc) })
const supplied = readJson(legacyFile)
const legacy = Object.fromEntries(['voter', 'factoryRegistry', 'votingRewardsFactory', 'poolFactory', 'wrappedDoge']
  .map(name => [name, getAddress(supplied[name])]))
const artifactsDirectory = fileURLToPath(new URL('../artifacts/', import.meta.url))
const artifact = name => readJson(join(artifactsDirectory, `${name}.json`))
const read = (address, abi, functionName, args = []) => client.readContract({ address, abi, functionName, args })

if (await client.getChainId() !== chain.id) throw new Error('Expected DogeOS Chikyū chain ID 6281971')
await Promise.all(Object.entries(legacy).map(async ([name, address]) => {
  if (!await client.getCode({ address })) throw new Error(`Legacy ${name} has no code on DogeOS Chikyū`)
}))
const [registry, legacyFactories, registryOwner] = await Promise.all([
  read(legacy.voter, voterAbi, 'factoryRegistry'),
  read(legacy.factoryRegistry, registryAbi, 'factoriesToPoolFactory', [legacy.poolFactory]),
  read(legacy.factoryRegistry, registryAbi, 'owner'),
])
if (registry !== legacy.factoryRegistry || legacyFactories[0] !== legacy.votingRewardsFactory) {
  throw new Error('Legacy Voter and registry differ from supplied addresses')
}

const estimate = await client.estimateGas({ data: artifact('CLPool').bytecode })
const gasLimit = (await client.getBlock()).gasLimit
if (estimate * 115n / 100n >= gasLimit) throw new Error('CLPool creation exceeds the safe gas budget of the latest block')
console.log(`Chain ${chain.id}. Registry owner ${registryOwner}. CLPool creation estimate ${estimate} gas, block limit ${gasLimit}.`)
if (!broadcast) {
  console.log('Read-only deployment check passed. Use --broadcast with the registry owner’s dedicated testnet signer.')
  process.exit(0)
}

const keyFile = process.env.SLIPSTREAM_PRIVATE_KEY_FILE
if (!keyFile) throw new Error('Set SLIPSTREAM_PRIVATE_KEY_FILE to your dedicated Chikyū signer key file')
const key = readFileSync(keyFile, 'utf8').trim().replace(/^0x/, '')
if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new Error('The signer key file must contain exactly one 32-byte private key')
const account = privateKeyToAccount(`0x${key}`)
if (account.address !== registryOwner) throw new Error('The testnet signer must be the legacy FactoryRegistry owner')
const wallet = createWalletClient({ account, chain, transport: http(rpc) })
const state = existsSync(stateFile) ? readJson(stateFile) : { chainId: chain.id, legacy, deployer: account.address, contracts: {}, receipts: {} }
if (state.chainId !== chain.id || state.deployer !== account.address || Object.entries(legacy).some(([name, address]) => state.legacy?.[name] !== address)) {
  throw new Error('The output file describes a different chain, signer or legacy deployment')
}
function save() {
  const temporary = `${stateFile}.tmp`
  writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n')
  renameSync(temporary, stateFile)
}
async function latestGasBudget(estimate) {
  const gas = estimate * 115n / 100n
  if (gas >= (await client.getBlock()).gasLimit) throw new Error(`Transaction needs ${gas} gas with its buffer`)
  return gas
}

async function confirm(name) {
  const hash = state.receipts[name]
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 })
  if (receipt.status !== 'success') throw new Error(`${name} reverted in transaction ${hash}`)
  return receipt
}

async function deploy(name, args = []) {
  if (state.contracts[name]) {
    if (!await client.getCode({ address: state.contracts[name] })) throw new Error(`${name} from the checkpoint has no code`)
    return state.contracts[name]
  }
  const { abi, bytecode } = artifact(name)
  if (!state.receipts[name]) {
    const data = encodeDeployData({ abi, bytecode, args })
    const gas = await latestGasBudget(await client.estimateGas({ account, data }))
    state.receipts[name] = await wallet.deployContract({ abi, bytecode, args, gas })
    save()
  }
  const receipt = await confirm(name)
  state.contracts[name] = getAddress(receipt.contractAddress)
  save()
  console.log(`${name} ${state.contracts[name]} (${receipt.gasUsed} gas)`)
  return state.contracts[name]
}

async function write(name, address, abi, functionName, args) {
  if (!state.receipts[name]) {
    const { request } = await client.simulateContract({ account, address, abi, functionName, args })
    const gas = await latestGasBudget(await client.estimateContractGas({ account, address, abi, functionName, args }))
    state.receipts[name] = await wallet.writeContract({ ...request, gas })
    save()
  }
  await confirm(name)
}

const clPool = await deploy('CLPool')
const factory = await deploy('CLFactory', [legacy.voter, clPool])
const gauge = await deploy('CLGauge')
const gaugeFactory = await deploy('CLGaugeFactory', [legacy.voter, gauge])
const descriptor = await deploy('PuppyPositionDescriptor')
await deploy('PuppyTickLens')
const positionManager = await deploy('NonfungiblePositionManager', [factory, legacy.wrappedDoge, descriptor, 'PuppySwap CL Position', 'PUP-CL'])
await deploy('SwapRouter', [factory, legacy.wrappedDoge])
await deploy('QuoterV2', [factory, legacy.wrappedDoge])
await deploy('MixedRouteQuoterV1', [factory, legacy.poolFactory, legacy.wrappedDoge])
const swapFees = await deploy('CustomSwapFeeModule', [factory])
const unstakedFees = await deploy('CustomUnstakedFeeModule', [factory])
const gaugeFactoryAbi = artifact('CLGaugeFactory').abi
const factoryAbi = artifact('CLFactory').abi

const registeredManager = await read(gaugeFactory, gaugeFactoryAbi, 'nft')
if (registeredManager === zeroAddress) {
  await write('setPositionManager', gaugeFactory, gaugeFactoryAbi, 'setNonfungiblePositionManager', [positionManager])
} else if (registeredManager !== positionManager) {
  throw new Error('Gauge factory already points at a different position manager')
}
await write('setSwapFeeModule', factory, factoryAbi, 'setSwapFeeModule', [swapFees])
await write('setUnstakedFeeModule', factory, factoryAbi, 'setUnstakedFeeModule', [unstakedFees])
if (!await read(registry, registryAbi, 'isPoolFactoryApproved', [factory])) {
  await write('approveFactory', registry, registryAbi, 'approve', [factory, legacy.votingRewardsFactory, gaugeFactory])
}
const [registeredRewardsFactory, registeredGaugeFactory] = await read(registry, registryAbi, 'factoriesToPoolFactory', [factory])
if (registeredRewardsFactory !== legacy.votingRewardsFactory || registeredGaugeFactory !== gaugeFactory) {
  throw new Error('Registry did not return the expected factory path')
}
console.log(`Registered Slipstream factory ${factory} in ${registry}`)
