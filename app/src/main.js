import {
  createPublicClient, createWalletClient, custom, defineChain, erc20Abi, formatUnits,
  getAddress, http, parseAbi, zeroAddress
} from 'viem'
import { amountUnits, chainId, explorer, floorAfterSlippage, rpcUrl, slippageBps, validateDeployment } from './order.js'
import './style.css'

const chain = defineChain({
  id: chainId,
  name: 'DogeOS Chikyū Testnet',
  nativeCurrency: { name: 'Dogecoin', symbol: 'DOGE', decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
  blockExplorers: { default: { name: 'DogeOS L2Scan', url: explorer } },
  testnet: true
})
const client = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 10_000, retryCount: 1 }) })
const factoryAbi = parseAbi([
  'function getPool(address tokenA, address tokenB, bool stable) view returns (address)',
  'function getFee(address pool, bool stable) view returns (uint256)'
])
const routerAbi = parseAbi([
  'struct Route { address from; address to; bool stable; address factory; }',
  'function defaultFactory() view returns (address)',
  'function getReserves(address tokenA, address tokenB, bool stable, address factory) view returns (uint256, uint256)',
  'function getAmountsOut(uint256 amountIn, Route[] routes) view returns (uint256[])',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 minOut, Route[] routes, address to, uint256 deadline) returns (uint256[])',
  'function quoteAddLiquidity(address tokenA, address tokenB, bool stable, address factory, uint256 amountADesired, uint256 amountBDesired) view returns (uint256, uint256, uint256)',
  'function addLiquidity(address tokenA, address tokenB, bool stable, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) returns (uint256, uint256, uint256)'
])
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
let refreshTimer

function status(message = '', error = false) {
  $('status').textContent = message
  $('status').classList.toggle('error', error)
}

function summaryError(error) {
  return error.shortMessage || error.message || 'The request failed.'
}

function readable(value, decimals, digits = 6) {
  const [whole, fraction] = formatUnits(value, decimals).split('.')
  const truncated = (fraction ?? '').slice(0, digits).replace(/0+$/, '')
  return truncated ? whole + '.' + truncated : value > 0n && whole === '0' ? '<0.' + '0'.repeat(digits - 1) + '1' : whole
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
    const pool = await client.readContract({
      address: deployment.factory, abi: factoryAbi, functionName: 'getPool', args: [from.address, to.address, stable]
    })
    if (id !== refreshId) return
    if (pool === zeroAddress) {
      status('This token pair has no ' + $('pool-type').value + ' pool.')
      return
    }
    const lpBalance = account ? erc(pool, 'balanceOf', [account]) : undefined
    const balances = account ? Promise.all([from, to].map(token => erc(token.address, 'balanceOf', [account]))) : undefined
    const [reserves, fee, shares, available] = await Promise.all([
      router('getReserves', [from.address, to.address, stable, deployment.factory]),
      client.readContract({ address: deployment.factory, abi: factoryAbi, functionName: 'getFee', args: [pool, stable] }),
      lpBalance, balances
    ])
    if (id !== refreshId) return
    marketPanel(pair, pool, reserves, fee, shares)
    if (available) {
      $('balance-a').textContent = 'Balance ' + readable(available[0], from.decimals)
      $('balance-b').textContent = 'Balance ' + readable(available[1], to.decimals)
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
      $('limit').textContent = readable(quote.minimum, to.decimals) + ' ' + to.symbol
    } else {
      $('limit-label').textContent = 'Estimated LP tokens'
      $('limit').textContent = readable(quote.shares, 18)
    }
    $('limit-label').hidden = $('limit').hidden = false
    if (available && (available[0] < quote.rawA || mode === 'liquidity' && available[1] < quote.rawB)) {
      status('Insufficient token balance.', true)
      return
    }
    pendingOrder = { ...pair, ...quote, kind: mode }
    status(mode === 'liquidity' ? 'Estimated deposit: ' + readable(quote.useA, from.decimals) + ' ' + from.symbol
      + ' and ' + readable(quote.useB, to.decimals) + ' ' + to.symbol + '.' : '')
    updateAction()
  } catch (error) {
    if (id === refreshId) status(summaryError(error), true)
  }
}

function scheduleRefresh() {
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
  $('amount-b').readOnly = mode === 'swap'
  $('amount-b').value = ''
  scheduleRefresh()
}

function injected() {
  if (!window.ethereum?.request) throw new Error('Install or open an EVM-compatible wallet to continue.')
  return window.ethereum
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

async function connect() {
  if (!deployment || busy) return
  busy = true
  updateAction()
  try {
    const provider = injected()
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
    return
  } finally {
    busy = false
    updateAction()
  }
  refresh()
}

async function send(order) {
  const owner = account
  const provider = injected()
  const wallet = createWalletClient({ account: owner, chain, transport: custom(provider) })

  async function transact(request, label) {
    await walletState()
    if (account !== owner || walletChain !== chainId) throw new Error('Account or network changed. Refresh the quote and retry.')
    status(label + ' awaiting wallet approval…')
    const simulation = await client.simulateContract({ ...request, account: owner })
    if (request.functionName === 'approve' && simulation.result !== true) throw new Error('Token approval simulation returned false.')
    const hash = await wallet.writeContract(simulation.request)
    status(label + ' submitted. Waiting for confirmation…')
    $('receipt').href = explorer + '/tx/' + hash
    $('receipt').hidden = false
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 })
    if (receipt.status !== 'success') throw new Error(label + ' reverted. Refresh the quote and retry.')
  }

  const approval = async (token, amount) => {
    if (await erc(token.address, 'allowance', [owner, deployment.router]) >= amount) return
    await transact({ address: token.address, abi: erc20Abi, functionName: 'approve', args: [deployment.router, amount] }, 'Approve ' + token.symbol)
  }
  await approval(order.from, order.rawA)
  if (order.kind === 'liquidity') await approval(order.to, order.rawB)
  const { timestamp } = await client.getBlock()
  const deadline = timestamp + 180n
  const request = order.kind === 'swap'
    ? { functionName: 'swapExactTokensForTokens', args: [order.rawA, order.minimum, order.route, owner, deadline] }
    : { functionName: 'addLiquidity', args: [order.from.address, order.to.address, order.stable,
      order.rawA, order.rawB, order.minA, order.minB, owner, deadline] }
  await transact({ address: deployment.router, abi: routerAbi, ...request }, order.kind === 'swap' ? 'Swap' : 'Deposit')
}

async function submit(event) {
  event.preventDefault()
  if (busy) return
  if (!account || walletChain !== chainId) return connect()
  if (!pendingOrder) return
  const order = pendingOrder
  busy = true
  refreshId++
  updateAction()
  let complete = false
  try {
    await send(order)
    $('amount-a').value = $('amount-b').value = ''
    complete = true
  } catch (error) {
    status(summaryError(error), true)
  } finally {
    busy = false
    clearQuote()
  }
  if (complete) {
    await refresh()
    status(order.kind === 'swap' ? 'Swap confirmed.' : 'Liquidity added.')
  } else {
    // Keep the error visible. An edit obtains a fresh quote before retrying.
    $('amount-a').focus()
  }
}

$('trade-form').addEventListener('submit', submit)
$('connect').addEventListener('click', connect)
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
for (const id of ['token-a', 'token-b', 'pool-type']) $(id).addEventListener('change', scheduleRefresh)
for (const name of ['chainChanged', 'accountsChanged']) window.ethereum?.on?.(name, async () => {
  try {
    await walletState()
    updateAction()
    if (!busy) scheduleRefresh()
  } catch (error) {
    status(summaryError(error), true)
  }
})

async function start() {
  updateAction()
  try {
    const response = await fetch(new URL('deployment.json', document.baseURI), { cache: 'no-store' })
    if (response.status === 404) {
      status('Testnet preview. Trading opens when the deployment is verified.')
      return
    }
    if (!response.ok) throw new Error('The deployment manifest is unavailable.')
    let data
    try { data = await response.json() } catch { throw new Error('The deployment manifest is invalid.') }
    const config = validateDeployment(data)
    const [rpcChain, factory] = await Promise.all([
      client.getChainId(),
      client.readContract({ address: config.router, abi: routerAbi, functionName: 'defaultFactory' })
    ])
    if (rpcChain !== chainId || getAddress(factory) !== config.factory) throw new Error('The RPC and deployment manifest do not match.')
    deployment = config
    for (const id of ['token-a', 'token-b']) {
      $(id).replaceChildren(...deployment.tokens.map(token => new Option(token.symbol, token.address)))
    }
    $('token-b').selectedIndex = 1
    if (window.ethereum?.request) await walletState().catch(() => {})
    updateAction()
    await refresh()
  } catch (error) {
    status(summaryError(error), true)
  }
}
start()
