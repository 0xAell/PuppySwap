// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chainId, rpcUrl } from '../app/src/order.js'
import { demoAbi, escrowAbi, gaugeAbi, voterAbi, WEEK } from '../app/src/protocol.js'

const app = createRequire(new URL('../app/package.json', import.meta.url))
const { chromium } = app('playwright')
const { createPublicClient, erc20Abi, formatUnits, http, parseEther } = app('viem')
const { preview } = await import(app.resolve('vite'))
const root = fileURLToPath(new URL('../app/', import.meta.url))
const endpoint = new URL(process.env.PUPPY_QA_RPC || 'http://127.0.0.1:8545')
if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1')
  throw Error('Use a private loopback Anvil instance.')
const local = createPublicClient({ transport: http(endpoint.href), cacheTime: 0 })
assert.match(await local.request({ method: 'web3_clientVersion' }), /anvil/i)
assert.equal(await local.getChainId(), chainId)
const accounts = await local.request({ method: 'eth_accounts' })
const owner = accounts[1]
assert.ok(owner, 'The smoke test needs a second disposable Anvil account.')
const a = JSON.parse(await readFile(process.argv[2], 'utf8'))
const read = (address, abi, functionName, args = []) => local.readContract({ address, abi, functionName, args })
const tokens = await Promise.all(
  [a.pup, a.wrappedDoge, a.demoUsd, a.demoUsdc].map(async (address) => ({
    address,
    symbol: await read(address, erc20Abi, 'symbol'),
    decimals: await read(address, erc20Abi, 'decimals')
  }))
)
const manifest = {
  chainId,
  router: a.router,
  factory: a.poolFactory,
  tokens,
  protocol: Object.fromEntries(
    ['pup', 'wrappedDoge', 'voter', 'votingEscrow', 'rewardsDistributor'].map((k) => [k, a[k]])
  ),
  demoTokens: [a.demoUsd, a.demoUsdc],
  pools: [
    { address: a.pupDogePool, gauge: a.pupDogeGauge, tokens: [a.pup, a.wrappedDoge], stable: false },
    { address: a.stablePool, gauge: a.stableGauge, tokens: [a.demoUsd, a.demoUsdc], stable: true }
  ]
}
const snapshot = await local.request({ method: 'evm_snapshot' })
const server = await preview({ root, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1380, height: 940 }, serviceWorkers: 'block' })
  let served = { status: 404, body: '' }
  let treasuryServed = { status: 404, body: '' }
  await context.route('**/puppy-treasury.json', route => route.fulfill(treasuryServed))
  await context.route('**/deployment.json', (route) => route.fulfill(served))
  await context.route(rpcUrl, async (route) => {
    const body = route.request().postData()
    const reply = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    await route.fulfill({ status: reply.status, contentType: 'application/json', body: await reply.text() })
  })
  await context.exposeFunction('localWalletRequest', async ({ method, params = [] }) => {
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [owner]
    if (method === 'eth_chainId') return '0x' + chainId.toString(16)
    if (method !== 'eth_sendTransaction' || params[0]?.from?.toLowerCase() !== owner.toLowerCase()) {
      throw Error('Unsupported local wallet method ' + method)
    }
    let hash
    try {
      hash = await local.request({ method, params })
    } catch (error) {
      console.error('Local wallet RPC:', error.shortMessage, error.details)
      throw error
    }
    const receipt = await local.waitForTransactionReceipt({ hash, pollingInterval: 80 })
    if (receipt.status !== 'success') {
      const tx = await local.getTransaction({ hash })
      console.error(
        'Reverted local receipt',
        hash,
        'gas used',
        receipt.gasUsed.toString(),
        'gas limit',
        tx.gas.toString()
      )
    }
    return hash
  })
  await context.addInitScript(() => {
    const available = [
      {
        info: { name: 'Anvil QA', uuid: '10b699ad-2ccb-41ed-96e9-5e0a92512345' },
        provider: { request: (input) => window.localWalletRequest(input), on() {} }
      },
      {
        info: { name: 'Other wallet', uuid: '2a4ff010-d00c-4ab5-a915-5efa66788f12' },
        provider: {
          request: () => {
            throw Error('Wrong wallet selected')
          }
        }
      }
    ]
    window.addEventListener('eip6963:requestProvider', () => {
      for (const detail of available) window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }))
    })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const ui = (id) => page.locator('#' + id)
  const go = (view) => page.locator('.main-nav a[href="#' + view + '"]').click()
  const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
  const balance = (token, account = owner) => read(token, erc20Abi, 'balanceOf', [account])
  async function confirmed(button, message) {
    const prior = await ui('activity-receipt').getAttribute('href')
    await button.click()
    await page.waitForFunction(
      ([text, prior]) => {
        const el = document.getElementById('activity')
        const status = document.getElementById('activity-status').textContent
        if (el.classList.contains('error')) throw Error(status)
        return status === text && document.getElementById('activity-receipt').getAttribute('href') !== prior
      },
      [message, prior],
      { timeout: 45000 }
    )
    await page.waitForFunction(() => !document.getElementById('connect').disabled)
    assert.match(await ui('activity-receipt').getAttribute('href'), /\/tx\/0x[a-f\d]{64}$/i)
    console.log(message)
  }
  async function manage(action, amount, result) {
    await ui('position-action').selectOption(action)
    if (amount) await ui('position-amount').fill(amount)
    await confirmed(ui('position-submit'), result)
  }
  await page.goto(url)
  await page.waitForFunction(() =>
    document.getElementById('network-state').textContent.startsWith('Deployment pending')
  )
  assert.ok(await ui('trade').isDisabled())
  if (process.env.PUPPY_QA_PREVIEWS) {
    await page.screenshot({ path: process.env.PUPPY_QA_PREVIEWS + '/desktop.png', fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: process.env.PUPPY_QA_PREVIEWS + '/mobile.png', fullPage: true })
    await page.setViewportSize({ width: 1380, height: 940 })
  }
  served = { json: { ...manifest, router: a.pup } }
  await ui('refresh-network').click()
  await page.waitForFunction(() =>
    document.getElementById('network-state').textContent.startsWith('Verification unavailable')
  )
  assert.ok(await ui('trade').isDisabled())
  served = { json: manifest }
  await ui('refresh-network').click()
  await page.waitForFunction(() => document.getElementById('network-state').textContent.startsWith('Live on'))
  await ui('connect').click()
  await page.getByRole('button', { name: 'Anvil QA', exact: true }).click()
  await page.waitForFunction(() => document.getElementById('connect').textContent.includes('…'))
  await go('faucet')
  for (const token of manifest.demoTokens) {
    const symbol = tokens.find((t) => t.address === token).symbol
    await confirmed(
      page.getByRole('button', { name: 'Claim ' + symbol, exact: true }),
      'Claim ' + symbol + ' confirmed.'
    )
    assert.equal(await balance(token), await read(token, demoAbi, 'claimAmount'))
  }
  await go('swap')
  await ui('amount-a').fill('0.02')
  await confirmed(ui('trade'), 'Swap confirmed.')
  assert.ok((await balance(a.pup)) > parseEther('1'))
  await ui('direction').click()
  await ui('amount-a').fill('0.1')
  await page.waitForFunction(() => document.getElementById('limit').textContent.endsWith(' DOGE'))
  await confirmed(ui('trade'), 'Swap confirmed.')
  await ui('liquidity-mode').click()
  await ui('amount-a').fill('0.1')
  await ui('match-reserves').click()
  await confirmed(ui('trade'), 'Liquidity added.')
  const nativeLP = await balance(a.pupDogePool)
  assert.ok(nativeLP > 0n)
  await go('pools')
  await ui('position-pool').selectOption(a.pupDogePool)
  await manage('remove', formatUnits(nativeLP, 18), 'Remove liquidity confirmed.')
  assert.equal(await balance(a.pupDogePool), 0n)
  await go('pools')
  await page.locator('.pool-card.stable').getByRole('button', { name: 'Add liquidity' }).click()
  await ui('amount-a').fill('20')
  await ui('match-reserves').click()
  await confirmed(ui('trade'), 'Liquidity added.')
  assert.ok((await balance(a.stablePool)) > 0n)
  await go('pools')
  await ui('position-pool').selectOption(a.stablePool)
  // Mixed-decimal volatile and stable pools can mint different LP units per deposited token.
  const minted = await balance(a.stablePool)
  const share = minted / 4n
  await manage('stake', formatUnits(share, 18), 'Stake LP tokens confirmed.')
  assert.equal(await read(a.stableGauge, gaugeAbi, 'balanceOf', [owner]), share)
  await manage('unstake', formatUnits(share / 2n, 18), 'Unstake LP tokens confirmed.')
  assert.equal(await read(a.stableGauge, gaugeAbi, 'balanceOf', [owner]), share - share / 2n)
  const beforeRemove = await balance(a.demoUsdc)
  await manage('remove', formatUnits(share, 18), 'Remove liquidity confirmed.')
  assert.ok((await balance(a.demoUsdc)) > beforeRemove)
  await page.locator('.pool-card.stable').getByRole('button', { name: 'Swap', exact: true }).click()
  await ui('amount-a').fill('10')
  await confirmed(ui('trade'), 'Swap confirmed.')
  await go('pools')
  const feeBalanceBefore = await balance(a.demoUsd)
  await manage('fees', null, 'Claim trading fees confirmed.')
  assert.ok((await balance(a.demoUsd)) > feeBalanceBefore)
  await go('vote')
  await ui('lock-amount').fill('0.5')
  await ui('lock-duration').selectOption('4')
  await confirmed(ui('lock-submit'), 'Create vePUP lock confirmed.')
  const id = await read(a.votingEscrow, escrowAbi, 'ownerToNFTokenIdList', [owner, 0n])
  assert.ok(id > 0n)
  const epoch = ((await local.getBlock()).timestamp / WEEK) * WEEK
  await local.request({ method: 'evm_setNextBlockTimestamp', params: [Number(epoch + WEEK + 7200n)] })
  await local.request({ method: 'evm_mine' })
  await ui('lock-id').fill(String(id))
  await ui('vote-pool').selectOption(a.stablePool)
  await confirmed(ui('vote-submit'), 'Vote for pool confirmed.')
  assert.ok((await read(a.voter, voterAbi, 'weights', [a.stablePool])) > 0n)
  await local.request({ method: 'evm_setNextBlockTimestamp', params: [Number(epoch + 2n * WEEK + 7200n)] })
  await local.request({ method: 'evm_mine' })
  await confirmed(ui('distribute'), 'Distribute epoch emissions confirmed.')
  await local.request({ method: 'evm_increaseTime', params: [3600] })
  await local.request({ method: 'evm_mine' })
  await go('pools')
  const rewardsBefore = await balance(a.pup)
  assert.ok((await read(a.stableGauge, gaugeAbi, 'earned', [owner])) > 0n)
  await manage('rewards', null, 'Claim emissions confirmed.')
  assert.ok((await balance(a.pup)) > rewardsBefore)
  await go('vote')
  await ui('vote-action').selectOption('fees')
  await confirmed(ui('vote-submit'), 'Claim voter fees confirmed.')
  await ui('vote-action').selectOption('rebase')
  await confirmed(ui('vote-submit'), 'Claim rebase confirmed.')
  await ui('vote-action').selectOption('reset')
  await confirmed(ui('vote-submit'), 'Clear votes confirmed.')
  assert.equal(await read(a.voter, voterAbi, 'weights', [a.stablePool]), 0n)
  const lock = await read(a.votingEscrow, escrowAbi, 'locked', [id])
  await local.request({ method: 'evm_setNextBlockTimestamp', params: [Number(lock[1]) + 1] })
  await local.request({ method: 'evm_mine' })
  await ui('vote-action').selectOption('unlock')
  await confirmed(ui('vote-submit'), 'Withdraw locked PUP confirmed.')
  assert.equal(await read(a.votingEscrow, escrowAbi, 'balanceOf', [owner]), 0n)
  await go('pools')
  await page.waitForFunction(
    (min) => Number(document.getElementById('market-block').dataset.block) >= min,
    Number(await local.getBlockNumber())
  )
  if (process.env.PUPPY_QA_SCREENSHOT) {
    await page.locator('body').evaluate(() => {
      document.getElementById('activity').hidden = true
      document.getElementById('network-state').textContent = 'Local integration run · Verified test contracts'
    })
    await page.screenshot({ path: process.env.PUPPY_QA_SCREENSHOT, fullPage: true })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const view of ['pools', 'vote', 'faucet', 'swap']) {
    await go(view)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      'Mobile layout overflows on ' + view
    )
  }
  if (process.argv[3]) {
    const market = JSON.parse(await readFile(process.argv[3], 'utf8'))
    await page.goto(url + '?series=puppy#treasury')
    await page.waitForFunction(() => document.getElementById('network-state').textContent.startsWith('PUPPY treasury deployment pending.'))
    assert.ok(await ui('treasury-add').isDisabled())
    assert.ok(await ui('treasury-policy').isVisible())
    for (const width of [320,390,550,800]) {
      await page.setViewportSize({width,height:844})
      assert.ok(await page.evaluate(() =>
        document.querySelector('.brand span').getBoundingClientRect().right <=
        document.querySelector('.account').getBoundingClientRect().left
      ), 'Header overlaps at ' + width + 'px')
    }
    await page.setViewportSize({width:390,height:844})
    treasuryServed = {json:market}
    await ui('refresh-network').click()
    await page.waitForFunction(() => document.getElementById('treasury-state').textContent.startsWith('Verified at block'))
    assert.ok(await ui('treasury-policy').isHidden())
    assert.match(await ui('treasury-backing').innerText(), /DOGE inside POL/)
    assert.match(await ui('treasury-reference').innerText(), /Waiting for a fresh/)
    assert.ok(await ui('treasury-convert').isDisabled())
    assert.ok(await ui('treasury-add').isDisabled())
    assert.equal(await ui('treasury-explorer').getAttribute('href'), market.treasury.address.replace(/^/, 'https://dogeos-testnet.l2scan.co/address/'))
    await go('faucet')
    await ui('connect').click()
    await page.getByRole('button', { name: 'Anvil QA', exact: true }).click()
    await confirmed(page.getByRole('button', {name:'Claim test PUPPY'}), 'Claim test PUPPY confirmed.')
    assert.equal(await balance(market.protocol.pup), parseEther('0.1'))
    const deposit = await local.request({method:'eth_sendTransaction',params:[{from:owner,to:market.treasury.address,value:'0xde0b6b3a7640000'}]})
    await local.waitForTransactionReceipt({hash:deposit})
    await go('treasury')
    await page.waitForFunction(() => !document.getElementById('treasury-settle').disabled)
    await confirmed(ui('treasury-settle'), 'Settle DOGE confirmed.')
    await page.waitForFunction(() => document.getElementById('treasury-backing').textContent.includes('0.7') && document.getElementById('treasury-backing').textContent.includes('0.3'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await ui('series-switch').click()
    await page.waitForFunction(() => document.getElementById('network-state').textContent.startsWith('Live on'))
    assert.equal(await ui('token-b').inputValue(),manifest.protocol.pup)
    console.log('Passed the PUPPY release, faucet, live DOGE split, stale-reference controls and series switch.')
  }
  assert.deepEqual(errors, [])
  console.log(
    'Passed local wallet, faucet, swaps, deposits, staking, withdrawal, fee claims, voting and mobile checks.'
  )
} finally {
  await browser.close()
  await server.close()
  assert.equal(await local.request({ method: 'evm_revert', params: [snapshot] }), true)
}
