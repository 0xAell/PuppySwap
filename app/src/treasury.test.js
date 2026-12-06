import assert from 'node:assert/strict'
import test from 'node:test'
import { chainId, loadSeriesManifest, validateDeployment } from './order.js'
import { perMillion, treasuryFields } from './treasury.js'

const addr = (n) => '0x' + n.toString(16).padStart(40, '0')
const t = Object.fromEntries(treasuryFields.map((name, i) => [name, addr(i + 16)]))
const release = {
  chainId,
  router: addr(1),
  factory: addr(2),
  pools: [{ address: addr(3), gauge: addr(4), tokens: [addr(5), addr(6)], stable: false }],
  tokens: [
    { address: addr(5), symbol: 'PUPPY', decimals: 18 },
    { address: addr(6), symbol: 'WDOGE', decimals: 18 }
  ],
  protocol: {
    pup: addr(5),
    wrappedDoge: addr(6),
    voter: addr(7),
    votingEscrow: addr(8),
    rewardsDistributor: addr(9)
  },
  treasury: t,
  demoTokens: []
}
const legacy = {
  ...release,
  treasury: undefined,
  tokens: [{ ...release.tokens[0], symbol: 'PUP' }, release.tokens[1]]
}
test('selects the verified treasury series and preserves explicit legacy links', async () => {
  const calls = []
  const fetch = async (file) => {
    calls.push(file)
    return Response.json(file === 'puppy-treasury.json' ? release : legacy)
  }
  assert.ok((await loadSeriesManifest(fetch)).treasury)
  assert.equal((await loadSeriesManifest(fetch, 'legacy')).treasury, undefined)
  assert.deepEqual(calls, ['puppy-treasury.json', 'deployment.json'])
})
test('an explicit PUPPY request cannot silently display a different token', async () => {
  for (const absent of [
    new Response(null, { status: 404 }),
    new Response('<html>', { headers: { 'content-type': 'text/html' } })
  ]) {
    const request = (file) => (file === 'puppy-treasury.json' ? absent : Response.json(legacy))
    assert.equal(await loadSeriesManifest(request, 'puppy'), undefined)
    assert.equal((await loadSeriesManifest(request)).tokens[0].symbol, 'PUP')
  }
  await assert.rejects(
    loadSeriesManifest(() => Response.json(legacy), 'puppy'),
    /verification data/
  )
  await assert.rejects(
    loadSeriesManifest(() => new Response(null, { status: 503 })),
    /unavailable/
  )
})
test('rejects incompatible token, treasury and voting market definitions', () => {
  for (const bad of [
    { ...release, treasury: { ...t, address: undefined } },
    { ...release, treasury: { ...t, legacyRouter: release.router } },
    { ...release, tokens: legacy.tokens },
    { ...release, pools: [{ ...release.pools[0], stable: true }] }
  ])
    assert.throws(() => validateDeployment(bad))
})
test('quotes DOGE per million PUPPY at full precision using fixed total supply', () => {
  const wad = 10n ** 18n,
    supply = 100_000_000n * wad
  assert.equal(perMillion(42n * wad, supply), (42n * wad) / 100n)
  assert.equal(perMillion(70n * wad + 30n * wad, supply), wad)
  assert.throws(() => perMillion(0n, 0n))
})
