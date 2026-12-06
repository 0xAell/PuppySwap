// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { toFunctionSelector } from 'viem'
import { contractPaths } from './build.mjs'

const load = name => JSON.parse(readFileSync(new URL(`../artifacts/${name}.json`, import.meta.url), 'utf8'))
const method = (name, signature) => toFunctionSelector(load(name).abi.find(entry => entry.type === 'function' && entry.name === signature))

test('all target contracts fit the runtime limit and have linked bytecode', () => {
  for (const name of Object.keys(contractPaths)) {
    const artifact = load(name)
    assert.ok(artifact.runtimeSize > 0 && artifact.runtimeSize <= 24_576, name)
    assert.match(artifact.bytecode, /^0x[0-9a-f]+$/i)
  }
})

test('CL uses the registry-facing gauge and pool ABIs', () => {
  assert.equal(method('CLGaugeFactory', 'createGauge'), toFunctionSelector('createGauge(address,address,address,address,bool)'))
  assert.equal(method('CLFactory', 'isPool'), toFunctionSelector('isPool(address)'))
  assert.equal(method('CLFactory', 'getPool'), toFunctionSelector('getPool(address,address,int24)'))
  assert.equal(method('PuppyTickLens', 'getPopulatedTicksInWord'), toFunctionSelector('getPopulatedTicksInWord(address,int16)'))
  assert.equal(method('PuppyPositionDescriptor', 'tokenURI'), toFunctionSelector('tokenURI(address,uint256)'))
})

test('the production closure omits upstream token art and test fixtures', () => {
  const sources = load('sources')
  assert.ok(sources.includes('puppy/PuppyPositionDescriptor.sol'))
  assert.ok(sources.every(file => !/\/(NFTSVG|NFTDescriptor|NonfungibleTokenPositionDescriptor)\.sol$|\/test\//.test(file)))
})
