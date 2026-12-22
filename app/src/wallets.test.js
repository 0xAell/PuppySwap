import assert from 'node:assert/strict'
import test from 'node:test'
import { chainId, explorer, rpcUrl } from './order.js'
import { createWalletController } from './wallets.js'

const accountA = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const accountB = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'
const chain = {
  id: chainId,
  name: 'DogeOS Chikyū Testnet',
  nativeCurrency: { name: 'Dogecoin', symbol: 'DOGE', decimals: 18 }
}

function harness(providers) {
  let busy = false
  let selected
  let resets = 0
  let refreshes = 0
  const errors = []
  const wallets = {
    current: () => selected,
    async choose() {
      const next = providers.shift()
      if (next instanceof Error) throw next
      selected = next
      return next
    }
  }
  const controller = createWalletController({
    wallets,
    chain,
    rpcUrl,
    explorer,
    canConnect: () => true,
    isBusy: () => busy,
    setBusy: (value) => {
      busy = value
    },
    resetViews: () => {
      resets++
    },
    refreshViews: async () => {
      assert.equal(busy, false, 'views must refresh only after busy clears')
      refreshes++
    },
    updateAction: () => {},
    clearStatus: () => {},
    showError: (error, includeActivity) => {
      errors.push({ message: error.message, includeActivity })
    }
  })
  return {
    controller,
    setBusy: (value) => {
      busy = value
    },
    select: (provider) => {
      selected = provider
    },
    stats: () => ({ resets, refreshes, errors })
  }
}

test('failed wallet switch clears previous account and chain and refreshes cleared views', async () => {
  const walletA = {
    async request({ method }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [accountA]
      if (method === 'eth_chainId') return '0x' + chainId.toString(16)
    }
  }
  const walletB = {
    async request() {
      throw new Error('Wrong wallet selected')
    }
  }
  const h = harness([walletA, walletB])
  await h.controller.connect(true)
  assert.equal(h.controller.account(), accountA)
  assert.equal(h.controller.chainId(), chainId)
  assert.equal(h.stats().refreshes, 1)

  await h.controller.connect(true)
  assert.equal(h.controller.account(), undefined)
  assert.equal(h.controller.chainId(), undefined)
  assert.equal(h.stats().resets, 2)
  assert.equal(h.stats().refreshes, 2)
  assert.deepEqual(h.stats().errors, [{ message: 'Wrong wallet selected', includeActivity: true }])
})

test('cancelling the wallet chooser keeps the existing wallet connected without blanking views', async () => {
  const walletA = {
    async request({ method }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [accountA]
      if (method === 'eth_chainId') return '0x' + chainId.toString(16)
    }
  }
  const h = harness([walletA, new Error('Wallet selection cancelled.')])
  await h.controller.connect(true)
  await h.controller.connect(true)
  assert.equal(h.controller.account(), accountA)
  assert.equal(h.controller.chainId(), chainId)
  assert.equal(h.stats().resets, 1)
  assert.equal(h.stats().refreshes, 1)
  assert.deepEqual(h.stats().errors, [{ message: 'Wallet selection cancelled.', includeActivity: true }])
})

test('provider disconnect errors still refresh views and busy changes reconcile afterwards', async () => {
  let failReads = false
  let currentAccount = accountA
  const provider = {
    async request({ method }) {
      if (failReads) throw new Error('Provider disconnected')
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [currentAccount]
      if (method === 'eth_chainId') return '0x' + chainId.toString(16)
    }
  }
  const h = harness([provider])
  await h.controller.connect(true)
  assert.equal(h.stats().refreshes, 1)

  failReads = true
  await h.controller.handleProviderChange()
  assert.equal(h.controller.account(), undefined)
  assert.equal(h.controller.chainId(), undefined)
  assert.equal(h.stats().refreshes, 2)
  assert.equal(h.stats().errors.at(-1).message, 'Provider disconnected')

  failReads = false
  currentAccount = accountB
  h.setBusy(true)
  await h.controller.handleProviderChange()
  assert.equal(h.controller.account(), accountB)
  assert.equal(h.stats().refreshes, 2)
  h.setBusy(false)
  assert.equal(await h.controller.reconcileAfterBusy(false), true)
  assert.equal(h.stats().refreshes, 3)
  assert.equal(await h.controller.reconcileAfterBusy(false), false)
})
