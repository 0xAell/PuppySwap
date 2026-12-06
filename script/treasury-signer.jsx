// SPDX-License-Identifier: GPL-3.0-or-later
// Copied to the private, loopback DogeOS wallet app by prepare-treasury-signing.mjs.
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChainTypeEnum, WalletConnectProvider, useAccount, useWalletConnect } from '@dogeos/dogeos-sdk'
import '@dogeos/dogeos-sdk/style.css'
import { createPublicClient, formatEther, getAddress, http, numberToHex } from 'viem'

if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw Error('Open the local signing page.')
const root = document.getElementById('root')
const digest = root.dataset.plan
const chain = {
  id: 6281971,
  name: 'DogeOS Chikyū',
  testnet: true,
  nativeCurrency: { name: 'Test DOGE', symbol: 'DOGE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.dogeos.com/'] } }
}
const rpc = createPublicClient({ chain, transport: http(), cacheTime: 0 })
const config = {
  clientId: root.dataset.client,
  defaultConnectChain: ChainTypeEnum.EVM,
  chains: { evm: [chain] }
}
const storageKey = 'puppyswap-treasury-' + digest
const same = (left, right) => (left?.toLowerCase() ?? null) === (right?.toLowerCase() ?? null)

async function loadPlan() {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw Error('Invalid local digest')
  const response = await fetch('/puppy-treasury/' + digest + '.json', { cache: 'no-store' })
  if (!response.ok) throw Error('Signing plan unavailable')
  const data = await response.arrayBuffer()
  const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
  if (hex !== digest) throw Error('Signing plan has changed')
  const plan = JSON.parse(new TextDecoder().decode(data))
  const genesis = await rpc.getBlock({ blockNumber: 0n })
  if (plan.chainId !== chain.id || (await rpc.getChainId()) !== chain.id || genesis.hash !== plan.genesis)
    throw Error('Chikyū chain mismatch')
  return plan
}
async function verify(hash, expected, wallet) {
  const receipt = await rpc.waitForTransactionReceipt({ hash, confirmations: 1, timeout: 150000 })
  const actual = await rpc.getTransaction({ hash })
  if (
    receipt.status !== 'success' ||
    actual.blockHash !== receipt.blockHash ||
    actual.nonce !== expected.nonce ||
    !same(actual.from, wallet) ||
    !same(actual.to, expected.to) ||
    !same(actual.input, expected.data) ||
    actual.value !== BigInt(expected.value)
  )
    throw Error('Receipt differs from the signed plan. Stop and reconcile ' + hash)
}
function Desk() {
  const { address, chainId, currentProvider } = useAccount()
  const { openModal, isConnected } = useWalletConnect()
  const [plan, setPlan] = useState(null),
    [log, setLog] = useState([]),
    [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState('Reading the pinned plan and Chikyū receipts.')
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    async function restore() {
      const data = await loadPlan(),
        saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
      if (saved.length > data.transactions.length) throw Error('Invalid checkpoint')
      let count = 0
      for (const hash of saved) {
        await verify(hash, data.transactions[count], data.wallet)
        count++
      }
      if (active) {
        setPlan(data)
        setIndex(count)
        setLog(saved)
        setStatus('Ready for review.')
      }
    }
    restore().catch((e) => {
      if (active) setStatus(e.shortMessage || e.message)
    })
    return () => {
      active = false
    }
  }, [])
  const t = plan?.transactions[index]
  const connected = Boolean(plan && isConnected && same(address, plan.wallet) && Number(chainId) === chain.id)
  async function signOne() {
    if (lock.current || !t || !connected || !currentProvider) return
    lock.current = true
    setBusy(true)
    try {
      const accounts = await currentProvider.request({ method: 'eth_accounts' })
      const network = await currentProvider.request({ method: 'eth_chainId' })
      if (!same(accounts[0], plan.wallet) || Number(network) !== chain.id)
        throw Error('Wallet or chain changed')
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
      let hash = saved[index]
      if (!hash) {
        const [latest, pending] = await Promise.all(
          ['latest', 'pending'].map((blockTag) => rpc.getTransactionCount({ address: plan.wallet, blockTag }))
        )
        if (latest !== t.nonce || pending !== latest)
          throw Error('Wallet nonce changed. Reconcile the previously submitted transactions.')
        const args = {
          account: getAddress(plan.wallet),
          ...(t.to ? { to: t.to } : {}),
          data: t.data,
          value: BigInt(t.value)
        }
        const estimate = await rpc.estimateGas(args)
        const request = {
          from: plan.wallet,
          ...(t.to ? { to: t.to } : {}),
          data: t.data,
          value: t.value,
          chainId: numberToHex(chain.id),
          nonce: numberToHex(t.nonce),
          gas: numberToHex((estimate * 12n) / 10n),
          gasPrice: numberToHex(await rpc.getGasPrice())
        }
        hash = await currentProvider.request({ method: 'eth_sendTransaction', params: [request] })
        saved.push(hash)
        localStorage.setItem(storageKey, JSON.stringify(saved))
        setLog(saved)
      }
      setStatus('Checking ' + hash)
      await verify(hash, t, plan.wallet)
      setIndex(index + 1)
      setStatus('Confirmed ' + hash)
    } catch (e) {
      setStatus(e.shortMessage || e.message || String(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <h1>PUPPY treasury release</h1>
      <p>DogeOS Chikyū · 6281971</p>
      {plan && (
        <>
          <p>
            Project wallet <code>{plan.wallet}</code>
          </p>
          <p>
            Completed {index} of {plan.transactions.length} transactions
          </p>
        </>
      )}
      {t && (
        <section>
          <h2>{t.label}</h2>
          <p>
            Nonce {t.nonce} · {formatEther(BigInt(t.value))} test DOGE before gas
          </p>
          <p>{t.to || 'New contract'}</p>
          <details>
            <summary>Review calldata</summary>
            <code>{t.data}</code>
          </details>
        </section>
      )}
      {t &&
        (!connected ? (
          <button onClick={openModal}>Connect the project wallet</button>
        ) : (
          <button onClick={signOne} disabled={busy}>
            {busy ? 'Checking wallet and receipt…' : 'Review and sign this transaction'}
          </button>
        ))}
      {plan && !t && <p>All transactions confirmed. Verify and publish the receipt record.</p>}
      <p role="status">{status}</p>
      <details>
        <summary>Receipt hashes</summary>
        <pre>{JSON.stringify(log, null, 2)}</pre>
      </details>
      <small>Plan SHA-256 {digest}</small>
    </>
  )
}
createRoot(root).render(
  <WalletConnectProvider config={config}>
    <Desk />
  </WalletConnectProvider>
)
