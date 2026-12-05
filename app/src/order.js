import { getAddress, isAddress, parseUnits, zeroAddress } from 'viem'

export const chainId = 6281971
export const rpcUrl = 'https://rpc.testnet.dogeos.com/'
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
  return { router: address(deployment.router), factory: address(deployment.factory), tokens }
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
