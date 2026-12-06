// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import wrapper from 'solc/wrapper.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const cache = path.join(root, '.cache')
const output = path.join(root, 'artifacts')
export const contractPaths = {
  CLPool: 'contracts/core/CLPool.sol',
  CLFactory: 'contracts/core/CLFactory.sol',
  CLGauge: 'contracts/gauge/CLGauge.sol',
  CLGaugeFactory: 'contracts/gauge/CLGaugeFactory.sol',
  SwapRouter: 'contracts/periphery/SwapRouter.sol',
  QuoterV2: 'contracts/periphery/lens/QuoterV2.sol',
  MixedRouteQuoterV1: 'contracts/periphery/lens/MixedRouteQuoterV1.sol',
  NonfungiblePositionManager: 'contracts/periphery/NonfungiblePositionManager.sol',
  CustomSwapFeeModule: 'contracts/core/fees/CustomSwapFeeModule.sol',
  CustomUnstakedFeeModule: 'contracts/core/fees/CustomUnstakedFeeModule.sol',
  PuppyPositionDescriptor: 'puppy/PuppyPositionDescriptor.sol',
  PuppyTickLens: 'puppy/PuppyTickLens.sol'
}
const upstream = {
  slipstream: ['aerodrome-finance/slipstream', '5b529b4d418a6d2e394391a153dfbd0c98de937d', '88663bd5d05862a2398872d9cf6be776064f8ebeab800d5d94bae36635196421'],
  openzeppelin: ['OpenZeppelin/openzeppelin-contracts', '04695aecbd4d17dddfd55de766d10e3805d6f42f', 'e3aa11153c20d2727d45614b0d153c432291027af7efc0d4bf8454cfcf9e7de9'],
  nomad: ['nomad-xyz/ExcessivelySafeCall', '81cd99ce3e69117d665d7601c330ea03b97acce0', '93871d267561d580503eeb654204233cc0016dbe549282f51c2d12fd37ae62a0']
}
const remappings = ['@openzeppelin/=openzeppelin/', '@nomad-xyz/=nomad/']

async function verifiedDownload(file, url, expected) {
  mkdirSync(cache, { recursive: true })
  const digest = data => createHash('sha256').update(data).digest('hex')
  const local = path.join(cache, file)
  if (!existsSync(local)) {
    const response = await fetch(url, { signal: AbortSignal.timeout(25_000) })
    if (!response.ok) throw new Error(`Could not fetch ${url}: ${response.status}`)
    const data = Buffer.from(await response.arrayBuffer())
    if (digest(data) !== expected) throw new Error(`Unexpected digest for ${file}`)
    writeFileSync(local, data)
  }
  if (digest(readFileSync(local)) !== expected) throw new Error(`Unexpected digest for ${file}`)
  return local
}

async function sourceArchive(name, [repo, revision, expected]) {
  const archive = await verifiedDownload(`${name}-${revision}.tar.gz`, `https://codeload.github.com/${repo}/tar.gz/${revision}`, expected)
  const clean = path.join(cache, name)
  rmSync(clean, { recursive: true, force: true })
  mkdirSync(clean, { recursive: true })
  execFileSync('tar', ['-xzf', archive, '-C', clean, '--strip-components=1'])
}

function loadSources() {
  const sources = {}
  function visit(name) {
    if (sources[name]) return
    const [domain, ...parts] = name.split('/')
    const filename = domain === 'puppy' ? path.join(root, 'contracts', ...parts)
      : domain === 'contracts' ? path.join(cache, 'slipstream', name) : path.join(cache, domain, ...parts)
    if (!['contracts', 'puppy', 'openzeppelin', 'nomad'].includes(domain) || name.includes('/test/')) {
      throw new Error(`Unexpected source ${name}`)
    }
    const content = readFileSync(filename, 'utf8')
    sources[name] = { content }
    for (const match of content.matchAll(/(?:^|\n)\s*import\s+[^;]*?["']([^"']+)["'][^;]*;/g)) {
      const requested = match[1]
      const mapped = requested.replace(/^@openzeppelin\//, 'openzeppelin/').replace(/^@nomad-xyz\//, 'nomad/')
      visit(mapped.startsWith('.') ? path.posix.join(path.posix.dirname(name), mapped) : mapped)
    }
  }
  for (const name of Object.values(contractPaths)) visit(name)
  return sources
}

async function build() {
  const version = 'soljson-v0.7.6+commit.7338295f.js'
  const [compilerFile] = await Promise.all([
    verifiedDownload('solc-0.7.6.cjs', `https://binaries.soliditylang.org/bin/${version}`, 'b94e69dfb056b3e26080f805ab43b668afbc0ac70bf124bfb7391ecfc0172ad2'),
    ...Object.entries(upstream).map(([name, pin]) => sourceArchive(name, pin)),
  ])
  const solc = wrapper(createRequire(import.meta.url)(compilerFile))
  const sources = loadSources()
  const outputSelection = Object.fromEntries(Object.entries(contractPaths).map(([name, file]) => [
    file, { [name]: ['abi', 'evm.bytecode.object', 'evm.bytecode.linkReferences', 'evm.deployedBytecode.object'] }
  ]))
  const settings = { remappings, optimizer: { enabled: true, runs: 200 }, metadata: { bytecodeHash: 'none' }, outputSelection }
  const compiled = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings })))
  const errors = compiled.errors?.filter(issue => issue.severity === 'error') ?? []
  if (errors.length) throw new Error(errors.map(issue => issue.formattedMessage).join('\n'))
  mkdirSync(output, { recursive: true })
  for (const [name, source] of Object.entries(contractPaths)) {
    const { abi, evm } = compiled.contracts[source][name]
    const runtimeSize = evm.deployedBytecode.object.length / 2
    if (runtimeSize > 24_576 || Object.keys(evm.bytecode.linkReferences).length) {
      throw new Error(`${name} exceeds the runtime size limit or has unresolved links`)
    }
    const artifact = { name, source, abi, bytecode: `0x${evm.bytecode.object}`, runtimeSize }
    writeFileSync(path.join(output, `${name}.json`), JSON.stringify(artifact, null, 2) + '\n')
    console.log(`${name.padEnd(28)} ${runtimeSize.toLocaleString('en-US')} runtime bytes`)
  }
  writeFileSync(path.join(output, 'sources.json'), JSON.stringify(Object.keys(sources).sort(), null, 2) + '\n')
  console.log(`${solc.version()}, ${Object.keys(sources).length} source files`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build()
