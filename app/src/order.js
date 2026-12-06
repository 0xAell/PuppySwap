import { getAddress, isAddress, parseUnits, zeroAddress } from 'viem'

export const chainId = 6281971
export const rpcUrl = 'https://rpc.testnet.dogeos.com/'
export const chikyuGenesis = '0xf9f7c524dce38b51a4d28ec2f18680773e5ba9d3f5f430d0e05f92cfeb65b1bc'
export const explorer = 'https://dogeos-testnet.l2scan.co'

function address(value) {
  if (typeof value !== 'string' || !isAddress(value) || value.toLowerCase() === zeroAddress) {
    throw new Error('Deployment has an invalid contract address.')
  }
  return getAddress(value)
}

export function validateDeployment(deployment) {
  if (deployment?.chainId !== chainId || !Array.isArray(deployment.tokens)) {
    throw new Error('Expected a DogeOS Chikyū deployment.')
  }
  const tokens = deployment.tokens.map(token => {
    if (typeof token.symbol !== 'string' || !/^[A-Za-z0-9._-]{1,16}$/.test(token.symbol)
        || !Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 36) {
      throw new Error('Deployment has invalid token metadata.')
    }
    return { address: address(token.address), symbol: token.symbol, decimals: token.decimals }
  })
  if (tokens.length < 2 || new Set(tokens.map(token => token.address)).size !== tokens.length) {
    throw new Error('Deployment needs at least two distinct tokens.')
  }
  const basic = { router: address(deployment.router), factory: address(deployment.factory), tokens }
  if (deployment.protocol === undefined) return basic
  const required = ['pup', 'wrappedDoge', 'voter', 'votingEscrow', 'rewardsDistributor']
  const protocol = Object.fromEntries(required.map(key => [key, address(deployment.protocol[key])]))
  const known = new Set(tokens.map(token => token.address))
  if (!known.has(protocol.pup) || !known.has(protocol.wrappedDoge) || protocol.pup === protocol.wrappedDoge) {
    throw new Error('The protocol tokens are missing from the manifest.')
  }
  if (!Array.isArray(deployment.pools) || !Array.isArray(deployment.demoTokens)) throw new Error('Missing market configuration.')
  const pools = deployment.pools.map(pool => {
    if (typeof pool.stable !== 'boolean' || !Array.isArray(pool.tokens) || pool.tokens.length !== 2) throw new Error('Invalid market.')
    const pair = pool.tokens.map(address)
    if (pair[0] === pair[1] || !pair.every(token => known.has(token))) throw new Error('Unknown pool token.')
    return { address: address(pool.address), gauge: address(pool.gauge), stable: pool.stable, tokens: pair }
  })
  const demoTokens = deployment.demoTokens.map(address)
  if (new Set(pools.map(pool => pool.address)).size !== pools.length
      || new Set(pools.map(pool => pool.gauge)).size !== pools.length
      || new Set(demoTokens).size !== demoTokens.length || !demoTokens.every(token => known.has(token)
        && token !== protocol.pup && token !== protocol.wrappedDoge)) throw new Error('Invalid market or faucet addresses.')
  return { ...basic, protocol, pools, demoTokens }
}

export function amountUnits(value, decimals) {
  const text = value.trim()
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(text) || (text.split('.')[1]?.length ?? 0) > decimals) {
    throw new Error('Enter a positive amount within the token’s precision.')
  }
  const raw = parseUnits(text, decimals)
  if (raw <= 0n || raw >= 2n ** 256n) throw new Error('Enter a valid amount greater than zero.')
  return raw
}

export function slippageBps(value) {
  const bps = amountUnits(value, 2)
  if (bps > 500n) throw new Error('Slippage tolerance must be between 0.01% and 5%.')
  return bps
}

export function floorAfterSlippage(amount, bps) {
  if (amount <= 0n || bps < 1n || bps > 500n) throw new Error('Invalid quote or slippage limit.')
  const minimum = amount * (10_000n - bps) / 10_000n
  if (!minimum) throw new Error('The estimated output is too small for a protected trade.')
  return minimum
}
