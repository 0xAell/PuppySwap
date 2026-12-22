import { formatUnits, getAddress, parseAbi } from 'viem'
import { floorAfterSlippage } from './order.js'
import { verifyTreasury } from './treasury.js'

export const factoryAbi = parseAbi([
  'function getPool(address,address,bool) view returns (address)',
  'function getFee(address,bool) view returns (uint256)',
  'function voter() view returns (address)'
])
export const routerAbi = parseAbi([
  'struct Route { address from; address to; bool stable; address factory; }',
  'function defaultFactory() view returns (address)',
  'function weth() view returns (address)',
  'function voter() view returns (address)',
  'function getReserves(address,address,bool,address) view returns (uint256,uint256)',
  'function getAmountsOut(uint256,Route[]) view returns (uint256[])',
  'function swapExactTokensForTokens(uint256,uint256,Route[],address,uint256) returns (uint256[])',
  'function swapExactETHForTokens(uint256,Route[],address,uint256) payable returns (uint256[])',
  'function swapExactTokensForETH(uint256,uint256,Route[],address,uint256) returns (uint256[])',
  'function quoteAddLiquidity(address,address,bool,address,uint256,uint256) view returns (uint256,uint256,uint256)',
  'function addLiquidity(address,address,bool,uint256,uint256,uint256,uint256,address,uint256) returns (uint256,uint256,uint256)',
  'function addLiquidityETH(address,bool,uint256,uint256,uint256,address,uint256) payable returns (uint256,uint256,uint256)',
  'function quoteRemoveLiquidity(address,address,bool,address,uint256) view returns (uint256,uint256)',
  'function removeLiquidity(address,address,bool,uint256,uint256,uint256,address,uint256) returns (uint256,uint256)',
  'function removeLiquidityETH(address,bool,uint256,uint256,uint256,address,uint256) returns (uint256,uint256)'
])
export const voterAbi = parseAbi([
  'function ve() view returns (address)',
  'function gauges(address) view returns (address)',
  'function isAlive(address) view returns (bool)',
  'function weights(address) view returns (uint256)',
  'function totalWeight() view returns (uint256)',
  'function distribute(address[])',
  'function lastVoted(uint256) view returns (uint256)',
  'function isWhitelistedNFT(uint256) view returns (bool)',
  'function vote(uint256,address[],uint256[])',
  'function reset(uint256)',
  'function gaugeToFees(address) view returns (address)',
  'function gaugeToBribe(address) view returns (address)',
  'function claimFees(address[],address[][],uint256)',
  'function claimBribes(address[],address[][],uint256)'
])
export const gaugeAbi = parseAbi([
  'function stakingToken() view returns (address)',
  'function rewardToken() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function earned(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function rewardRate() view returns (uint256)',
  'function periodFinish() view returns (uint256)',
  'function deposit(uint256)',
  'function withdraw(uint256)',
  'function getReward(address)'
])
export const escrowAbi = parseAbi([
  'function token() view returns (address)',
  'function distributor() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function ownerToNFTokenIdList(address,uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
  'function locked(uint256) view returns (int128 amount,uint256 end,bool isPermanent)',
  'function balanceOfNFT(uint256) view returns (uint256)',
  'function createLock(uint256,uint256) returns (uint256)',
  'function withdraw(uint256)'
])
export const demoAbi = parseAbi([
  'function claim()',
  'function hasClaimed(address) view returns (bool)',
  'function claimAmount() view returns (uint256)'
])
export const poolAbi = parseAbi(['function claimFees() returns (uint256,uint256)'])
export const distributorAbi = parseAbi([
  'function claim(uint256) returns (uint256)',
  'function claimable(uint256) view returns (uint256)'
])
export const rewardAbi = parseAbi([
  'function rewardsListLength() view returns (uint256)',
  'function rewards(uint256) view returns (address)'
])

export function readable(value, decimals, digits = 6) {
  const [whole, fraction = ''] = formatUnits(value, decimals).split('.')
  const truncated = fraction.slice(0, digits).replace(/0+$/, '')
  return truncated
    ? whole + '.' + truncated
    : value > 0n && whole === '0'
      ? '<0.' + '0'.repeat(digits - 1) + '1'
      : whole
}

export const WEEK = 604800n
export function voteWindow(timestamp, lastVote = 0n, exempt = false) {
  const start = timestamp - (timestamp % WEEK)
  if (lastVote >= start) return 'This lock has already acted this epoch.'
  if (timestamp <= start + 3600n) return 'Voting opens one hour after the epoch begins.'
  if (!exempt && timestamp > start + WEEK - 3600n) return 'The regular voting window has closed for this epoch.'
  return ''
}

export async function quoteLiquidityOrder(readQuote, { from, to, stable, factory, rawA, rawB, bps, nativeIn }) {
  const [first, second, shares] = nativeIn
    ? await readQuote([to.address, from.address, stable, factory, rawB, rawA])
    : await readQuote([from.address, to.address, stable, factory, rawA, rawB])
  if (!shares) throw new Error('This pool cannot quote the entered amounts.')
  const [useA, useB] = nativeIn ? [second, first] : [first, second]
  return {
    rawA,
    rawB,
    useA,
    useB,
    shares,
    minA: floorAfterSlippage(useA, bps),
    minB: floorAfterSlippage(useB, bps)
  }
}

export function tradeRequest(order, owner, deadline) {
  const { from, to, stable, rawA, rawB, minA, minB } = order
  if (order.kind === 'swap') {
    const tail = [order.route, owner, deadline]
    if (order.nativeIn)
      return { functionName: 'swapExactETHForTokens', args: [order.minimum, ...tail], value: rawA }
    const functionName = order.nativeOut ? 'swapExactTokensForETH' : 'swapExactTokensForTokens'
    return { functionName, args: [rawA, order.minimum, ...tail] }
  }
  if (order.nativeIn || order.nativeOut) {
    const nativeFirst = order.nativeIn
    return {
      functionName: 'addLiquidityETH',
      args: [
        nativeFirst ? to.address : from.address,
        stable,
        nativeFirst ? rawB : rawA,
        nativeFirst ? minB : minA,
        nativeFirst ? minA : minB,
        owner,
        deadline
      ],
      value: nativeFirst ? rawA : rawB
    }
  }
  return {
    functionName: 'addLiquidity',
    args: [from.address, to.address, stable, rawA, rawB, minA, minB, owner, deadline]
  }
}

export async function verifyProtocol(client, config, blockNumber) {
  blockNumber ??= await client.getBlockNumber()
  async function match(address, abi, functionName, args, expected) {
    const result = await client.readContract({ address, abi, functionName, args, blockNumber })
    if (getAddress(result) !== expected) throw new Error('Contract wiring differs at ' + functionName + '.')
  }
  await match(config.router, routerAbi, 'defaultFactory', [], config.factory)
  if (!config.protocol) return
  const p = config.protocol
  const reads = [
    [config.router, routerAbi, 'weth', [], p.wrappedDoge],
    [config.router, routerAbi, 'voter', [], p.voter],
    [config.factory, factoryAbi, 'voter', [], p.voter],
    [p.voter, voterAbi, 've', [], p.votingEscrow],
    [p.votingEscrow, escrowAbi, 'token', [], p.pup],
    [p.votingEscrow, escrowAbi, 'distributor', [], p.rewardsDistributor]
  ]
  for (const pool of config.pools)
    reads.push(
      [config.factory, factoryAbi, 'getPool', [...pool.tokens, pool.stable], pool.address],
      [p.voter, voterAbi, 'gauges', [pool.address], pool.gauge],
      [pool.gauge, gaugeAbi, 'stakingToken', [], pool.address],
      [pool.gauge, gaugeAbi, 'rewardToken', [], p.pup]
    )
  for (let i = 0; i < reads.length; i += 3) await Promise.all(reads.slice(i, i + 3).map((args) => match(...args)))
  if (config.treasury) await verifyTreasury(client, config, blockNumber)
}
