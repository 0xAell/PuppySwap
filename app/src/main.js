import {
  createPublicClient, defineChain, erc20Abi, formatUnits,
  getAddress, http, zeroAddress
} from 'viem'
import { amountUnits, chainId, explorer, floorAfterSlippage, rpcUrl, slippageBps, loadSeriesManifest } from './order.js'
import { factoryAbi, readable, routerAbi, tradeRequest, verifyProtocol } from './protocol.js'
import { transactionSession } from './session.js'
import { createDesk } from './desk.js'
import { discoverWallets } from './wallets.js'
import './style.css'

const chain = defineChain({
  id: chainId,
  name: 'DogeOS Chikyū Testnet',
  nativeCurrency: { name: 'Dogecoin', symbol: 'DOGE', decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
  blockExplorers: { default: { name: 'DogeOS L2Scan', url: explorer } },
  testnet: true
})
const client = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 12_000, retryCount: 2, batch: { wait: 25, batchSize: 12 } }) })
const $ = id => document.getElementById(id)
const fields = ['amount-a', 'amount-b', 'token-a', 'token-b', 'pool-type', 'slippage', 'direction', 'swap-mode', 'liquidity-mode']
const dash = '—'
let deployment
let account
let walletChain
let mode = 'swap'
let busy = false
let pendingOrder
let refreshId = 0
let marketRatio
let starting = false
let refreshTimer

function status(message = '', error = false) {
  $('status').textContent = message
  $('status').classList.toggle('error', error)
}

function summaryError(error) {
  return error.shortMessage || error.message || 'The request failed.'
}

function exact(value, decimals) {
  return formatUnits(value, decimals)
}

function erc(address, functionName, args) {
  return client.readContract({ address, abi: erc20Abi, functionName, args })
}

function router(functionName, args = []) {
  return client.readContract({ address: deployment.router, abi: routerAbi, functionName, args })
}

function selections() {
  const [from, to] = ['token-a', 'token-b'].map(id => deployment.tokens[$(id).selectedIndex])
  if (!from || !to || from.address === to.address) throw new Error('Choose two different tokens.')
  return { from, to, stable: $('pool-type').value === 'stable' }
}

function updateAction() {
  $('connect').disabled = busy || !deployment
  $('native').disabled = busy || !deployment?.protocol
  $('match-reserves').disabled = busy || !marketRatio || !$('amount-a').value
  desk.controls()
  $('connect').textContent = account ? (walletChain === chainId ? account.slice(0, 6) + '…' + account.slice(-4) : 'Switch to DogeOS') : 'Connect wallet'
  if (!deployment) $('trade').textContent = 'Trading unavailable'
  else $('trade').textContent = !account ? 'Connect wallet' : walletChain !== chainId ? 'Switch to DogeOS' : mode === 'swap' ? 'Swap' : 'Add liquidity'
  $('trade').disabled = busy || !deployment || Boolean(account && walletChain === chainId && !pendingOrder)
  for (const id of fields) $(id).disabled = busy || !deployment
}

function clearQuote() {
  pendingOrder = undefined
  $('limit-label').hidden = $('limit').hidden = true
  if (mode === 'swap') $('amount-b').value = ''
  updateAction()
}

function marketPanel(pair, pool, reserves, fee, shares) {
  $('pool-link').hidden = !pool
  if (pool) $('pool-link').href = explorer + '/address/' + pool
  for (const [i, token] of [pair.from, pair.to].entries()) {
    const suffix = i ? 'b' : 'a'
    $('reserve-label-' + suffix).textContent = token.symbol + ' reserve'
    $('reserve-' + suffix).textContent = reserves ? readable(reserves[i], token.decimals) : dash
  }
  $('fee').textContent = fee == null ? dash : readable(fee, 2, 2) + '%'
  $('shares').textContent = shares == null ? dash : readable(shares, 18)
}

async function previewOrder(pair, rawA, bps) {
  const { from, to, stable } = pair
  const route = [{ from: from.address, to: to.address, stable, factory: deployment.factory }]
  if (mode === 'swap') {
    const [, out] = await router('getAmountsOut', [rawA, route])
    if (!out) throw new Error('This pool cannot quote the entered amount.')
    return { rawA, out, minimum: floorAfterSlippage(out, bps), route }
  }
  const rawB = amountUnits($('amount-b').value, to.decimals)
  const [useA, useB, shares] = await router('quoteAddLiquidity', [from.address, to.address, stable, deployment.factory, rawA, rawB])
  if (!shares) throw new Error('This pool cannot quote the entered amounts.')
  return { rawA, rawB, useA, useB, shares, minA: floorAfterSlippage(useA, bps), minB: floorAfterSlippage(useB, bps) }
}

async function refresh() {
  const id = ++refreshId
  if (!deployment || busy) return
  clearQuote()
  $('balance-a').textContent = $('balance-b').textContent = ''
  let pair
  try {
    pair = selections()
    marketPanel(pair)
    const { from, to, stable } = pair
    const wrapper = deployment.protocol?.wrappedDoge
    const hasNative = from.address === wrapper || to.address === wrapper
    $('native').hidden = $('native-label').hidden = !hasNative
    const nativeIn = $('native').checked && from.address === wrapper
    const nativeOut = $('native').checked && to.address === wrapper
    const pool = await client.readContract({
      address: deployment.factory, abi: factoryAbi, functionName: 'getPool', args: [from.address, to.address, stable]
    })
    if (id !== refreshId) return
    if (pool === zeroAddress) {
      status('This token pair has no ' + $('pool-type').value + ' pool.')
      return
    }
    const lpBalance = account ? erc(pool, 'balanceOf', [account]) : undefined
    const balances = account ? Promise.all([from, to].map((token,i) => (i === 0 ? nativeIn : nativeOut) ? client.getBalance({address:account}) : erc(token.address, 'balanceOf', [account]))) : undefined
    const [reserves, fee, shares, available] = await Promise.all([
      router('getReserves', [from.address, to.address, stable, deployment.factory]),
      client.readContract({ address: deployment.factory, abi: factoryAbi, functionName: 'getFee', args: [pool, stable] }),
      lpBalance, balances
    ])
    if (id !== refreshId) return
    marketRatio = reserves[0] > 0n && reserves[1] > 0n ? {pair,reserves} : undefined
    updateAction()
    marketPanel(pair, pool, reserves, fee, shares)
    if (available) {
      $('balance-a').textContent = 'Balance ' + readable(available[0], from.decimals) + (nativeIn ? ' DOGE' : '')
      $('balance-b').textContent = 'Balance ' + readable(available[1], to.decimals) + (nativeOut ? ' DOGE' : '')
    }
    if (mode === 'swap' && reserves.some(value => value === 0n)) {
      status('This pool needs liquidity before its first swap.')
      return
    }
    if (!$('amount-a').value.trim() || mode === 'liquidity' && !$('amount-b').value.trim()) {
      status()
      return
    }
    const quote = await previewOrder(pair, amountUnits($('amount-a').value, from.decimals), slippageBps($('slippage').value))
    if (id !== refreshId) return
    if (mode === 'swap') {
      $('amount-b').value = exact(quote.out, to.decimals)
      $('limit-label').textContent = 'Minimum received'
      $('limit').textContent = readable(quote.minimum, to.decimals) + ' ' + (nativeOut ? 'DOGE' : to.symbol)
    } else {
      $('limit-label').textContent = 'Estimated LP tokens'
      $('limit').textContent = readable(quote.shares, 18)
    }
    $('limit-label').hidden = $('limit').hidden = false
    if (available && (available[0] < quote.rawA || mode === 'liquidity' && available[1] < quote.rawB)) {
      status('Insufficient token balance.', true)
      return
    }
    pendingOrder = { ...pair, ...quote, nativeIn, nativeOut, kind: mode }
    status(mode === 'liquidity' ? 'Estimated deposit of ' + readable(quote.useA, from.decimals) + ' ' + (nativeIn ? 'DOGE' : from.symbol)
      + ' and ' + readable(quote.useB, to.decimals) + ' ' + (nativeOut ? 'DOGE' : to.symbol) + '.' : '')
    updateAction()
  } catch (error) {
    if (id === refreshId) status(summaryError(error), true)
  }
}

function scheduleRefresh() {
  marketRatio = undefined
  refreshId++
  clearTimeout(refreshTimer)
  clearQuote()
  refreshTimer = setTimeout(refresh, 240)
}

function selectMode(next) {
  if (busy || next === mode) return
  mode = next
  $('swap-mode').setAttribute('aria-pressed', String(mode === 'swap'))
  $('liquidity-mode').setAttribute('aria-pressed', String(mode === 'liquidity'))
  $('label-a').textContent = mode === 'swap' ? 'You pay' : 'First token amount'
  $('label-b').textContent = mode === 'swap' ? 'You receive' : 'Second token amount'
  $('direction').hidden = mode !== 'swap'
  $('match-reserves').hidden = mode !== 'liquidity'
  $('amount-b').readOnly = mode === 'swap'
  $('amount-b').value = ''
  scheduleRefresh()
}

function injected() {
  const provider = wallets.current()
  if (!provider?.request) throw new Error('Choose an EVM wallet to continue.')
  return provider
}

async function walletState(ask = false) {
  const provider = injected()
  const [accounts, network] = await Promise.all([
    provider.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' }),
    provider.request({ method: 'eth_chainId' })
  ])
  account = accounts[0] ? getAddress(accounts[0]) : undefined
  walletChain = Number(network)
}

async function connect(reselect = false) {
  if (!deployment || busy) return
  busy = true
  updateAction()
  try {
    const previous = wallets.current()
    const provider = await wallets.choose(reselect)
    if (provider !== previous) { account = undefined; desk.resetAccount() }
    await walletState(!account)
    if (walletChain !== chainId) {
      const chainIdHex = '0x' + chainId.toString(16)
      try {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] })
      } catch (error) {
        if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error
        await provider.request({ method: 'wallet_addEthereumChain', params: [{
          chainId: chainIdHex, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: [rpcUrl], blockExplorerUrls: [explorer]
        }] })
      }
      await walletState()
      if (walletChain !== chainId) throw new Error('Select DogeOS Chikyū in your wallet.')
    }
    if (!account) throw new Error('Select a wallet account to continue.')
    status()
  } catch (error) {
    status(summaryError(error), true)
    notify(summaryError(error),true)
    return
  } finally {
    busy = false
    updateAction()
  }
  refresh()
  desk.refresh()
}

function notify(message, error = false) {
  $('activity').hidden = false
  $('activity').classList.toggle('error',error)
  $('activity-status').textContent = message
}

function session() {
  return transactionSession({owner:account,provider:injected(),client,chain,router:deployment.router,notify,receiptLink(hash) {
    for (const id of ['receipt','activity-receipt']) {
      $(id).href = explorer + '/tx/' + hash
      $(id).hidden = false
    }
  }})
}

async function deskAction(label, action) {
  if (!deployment || busy) return
  if (!account || walletChain !== chainId) { await connect(); return }
  busy = true
  ++refreshId
  updateAction()
  $('activity-receipt').hidden = true
  notify('Checking ' + label + '…')
  try {
    await action(session())
    notify(label + ' confirmed.')
  } catch (e) { notify(summaryError(e),true) }
  finally {
    busy = false
    clearQuote()
    await Promise.all([desk.refresh(),refresh()])
  }
}

async function send(order) {
  const tx = session()
  if (!order.nativeIn) await tx.approve(order.from.address,deployment.router,order.rawA,order.from.symbol)
  if (order.kind === 'liquidity' && !order.nativeOut) await tx.approve(order.to.address,deployment.router,order.rawB,order.to.symbol)
  const request = tradeRequest(order,tx.owner,await tx.deadline())
  await tx.write(deployment.router,routerAbi,request.functionName,request.args,request.value,order.kind === 'swap' ? 'Swap' : 'Deposit')
}

async function submit(event) {
  event.preventDefault()
  if (busy) return
  if (!account || walletChain !== chainId) return connect()
  if (!pendingOrder) return
  const order = pendingOrder
  $('receipt').hidden = $('activity-receipt').hidden = true
  busy = true
  refreshId++
  updateAction()
  notify(order.kind === 'swap' ? 'Checking swap…' : 'Checking deposit…')
  let complete = false
  try {
    await send(order)
    $('amount-a').value = $('amount-b').value = ''
    complete = true
  } catch (error) {
    status(summaryError(error), true)
    notify(summaryError(error),true)
  } finally {
    busy = false
    clearQuote()
  }
  if (complete) {
    await refresh()
    status(order.kind === 'swap' ? 'Swap confirmed.' : 'Liquidity added.')
    notify(order.kind === 'swap' ? 'Swap confirmed.' : 'Liquidity added.')
    desk.refresh()
  } else {
    // Keep the error visible. An edit obtains a fresh quote before retrying.
    $('amount-a').focus()
  }
}

$('match-reserves').addEventListener('click', () => {
  if (busy || mode !== 'liquidity' || !marketRatio) return
  try {
    const {pair,reserves} = marketRatio
    const first = amountUnits($('amount-a').value,pair.from.decimals)
    const second = first * reserves[1] / reserves[0]
    if (!second) throw Error('The second amount rounds to zero. Increase the first amount.')
    $('amount-b').value = exact(second,pair.to.decimals)
    scheduleRefresh()
  } catch (error) { status(summaryError(error),true) }
})
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault()
  $('workspace').focus()
})
$('trade-form').addEventListener('submit', submit)
$('connect').addEventListener('click', () => connect(true))
$('swap-mode').addEventListener('click', () => selectMode('swap'))
$('liquidity-mode').addEventListener('click', () => selectMode('liquidity'))
$('direction').addEventListener('click', () => {
  const a = $('token-a'), b = $('token-b')
  const from = a.value
  a.value = b.value
  b.value = from
  scheduleRefresh()
})
for (const id of ['amount-a', 'amount-b', 'slippage']) $(id).addEventListener('input', scheduleRefresh)
for (const id of ['token-a', 'token-b', 'pool-type','native']) $(id).addEventListener('change', scheduleRefresh)
const wallets = discoverWallets($('wallet-dialog'), $('wallet-options'), async () => {
  desk.resetAccount()
  account = undefined
  walletChain = undefined
  try {
    await walletState()
    if (!busy) { scheduleRefresh(); desk.refresh() }
  } catch (error) { status(summaryError(error), true) }
  finally { updateAction() }
})

const desk = createDesk({
  client, state: () => ({deployment,account,busy}), run:deskAction,notify,
  selectMarket(pool,kind) {
    if (busy) return
    $('token-a').value=pool.tokens[0]; $('token-b').value=pool.tokens[1]
    $('pool-type').value=pool.stable?'stable':'volatile'
    selectMode(kind)
    scheduleRefresh()
  }
})
async function start() {
  if (starting || busy) return
  if (deployment) { await Promise.all([refresh(),desk.refresh()]); return }
  starting = true
  $('refresh-network').disabled = true
  $('network-state').textContent = 'Verifying contracts on Chikyū…'
  updateAction()
  try {
    const selection = new URLSearchParams(location.search).get('series')
    if (selection === 'puppy') {
      $('series-switch').href = '?series=legacy#swap'
      $('series-switch').textContent = 'Legacy PUP markets'
    }
    const config = await loadSeriesManifest(
      file => fetch(new URL(file, document.baseURI), {cache:'no-store'}), selection)
    if (!config) {
      $('launch-link').hidden = false
      const message = (selection === 'puppy' ? 'PUPPY treasury deployment pending.' : 'Deployment pending.') +
        ' Trading opens after the onchain receipts are verified.'
      status(message)
      $('network-state').textContent = message
      return
    }
    if (await client.getChainId() !== chainId) throw new Error('The RPC is on a different network.')
    await verifyProtocol(client,config)
    deployment = config
    if (config.treasury) {
      $('series-switch').href = '?series=legacy#swap'
      $('series-switch').textContent = 'Legacy PUP markets'
      $('treasury-nav').href = '#treasury'
      $('series-intro').textContent = 'Trade PUPPY and test DOGE on Chikyū.'
      document.querySelectorAll('[data-pup-symbol]').forEach(el => { el.textContent = 'PUPPY' })
      document.querySelectorAll('[data-ve-symbol]').forEach(el => { el.textContent = 'vePUPPY' })
      $('vote-action').querySelector('[value="rebase"]').remove()
    }
    $('launch-link').hidden = true
    for (const id of ['token-a', 'token-b']) {
      $(id).replaceChildren(...deployment.tokens.map(token => new Option(token.symbol, token.address)))
    }
    $('token-b').selectedIndex = 1
    if (config.protocol) { $('token-a').value = config.protocol.wrappedDoge; $('token-b').value = config.protocol.pup }
    $('network-state').textContent = 'Live on DogeOS Chikyū · Verified contracts'
    if (wallets.current()) await walletState().catch(() => {})
    updateAction()
    await Promise.all([refresh(),desk.refresh()])
  } catch (error) {
    status(summaryError(error), true)
    $('network-state').textContent = 'Verification unavailable. ' + summaryError(error)
  } finally {
    starting = false
    $('refresh-network').disabled = false
  }
}
$('refresh-network').addEventListener('click',start)
desk.go()
start()
setInterval(() => {
  if (document.hidden || busy || starting) return
  if (!deployment) { start(); return }
  if (['#pools','#vote','#faucet','#treasury'].includes(location.hash)) desk.refresh()
  else if ($('amount-a').value.trim()) refresh()
}, 45_000)
