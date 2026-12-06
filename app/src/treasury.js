import { erc20Abi, getAddress, parseAbi, zeroAddress } from 'viem'

export const treasuryAbi = parseAbi([
  'function puppy() view returns (address)',
  'function legacyRouter() view returns (address)',
  'function governance() view returns (address)',
  'function guardian() view returns (address)',
  'function inventory() view returns (address)',
  'function budget() view returns (address)',
  'function router() view returns (address)',
  'function pair() view returns (address)',
  'function doge() view returns (address)',
  'function reserve() view returns (address)',
  'function polCustody() view returns (address)',
  'function seedDoge() view returns (uint256)',
  'function totalSettled() view returns (uint256)',
  'function paused() view returns (bool)',
  'function routes(address) view returns (address pool,address feed)',
  'function backing() view returns (uint256 liquid,uint256 staging,uint256 inPool,uint256 supply)',
  'function settle() returns (uint256)',
  'function claimPOLFees()',
  'function convert(address,uint256,uint256) returns (uint256)',
  'function addPOL(uint256,uint256) returns (uint256)'
])
export const budgetAbi = parseAbi([
  'function manager() view returns (address)',
  'function token() view returns (address)',
  'function voter() view returns (address)',
  'function governance() view returns (address)',
  'function gaugePaid() view returns (uint256)',
  'function publicPaid() view returns (uint256)',
  'function hasClaimed(address) view returns (bool)',
  'function start() view returns (uint256)',
  'function distributionRoot(uint256) view returns (bytes32)',
  'function faucetClaimedInWeek(uint256) view returns (uint256)',
  'function hasClaimedAllocation(uint256,address) view returns (bool)',
  'function claim()',
  'function claimAllocation(uint256,bytes32[])'
])
const wiringAbi = parseAbi([
  'function manager() view returns (address)',
  'function token() view returns (address)',
  'function minter() view returns (address)',
  'function treasury() view returns (address)',
  'function factoryRegistry() view returns (address)',
  'function asset() view returns (address)',
  'function quoteAsset() view returns (address)',
  'function council() view returns (address)',
  'function getThreshold() view returns (uint256)',
  'function getOwners() view returns (address[])',
  'function hasRole(bytes32,address) view returns (bool)',
  'function PROPOSER_ROLE() view returns (bytes32)',
  'function getMinDelay() view returns (uint256)',
  'function isPoolFactoryApproved(address) view returns (bool)'
])
export const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)'
])
export const reserveAbi = parseAbi([
  'function getReserves() view returns (uint256,uint256,uint256)',
  'function token0() view returns (address)'
])
export const treasuryFields = [
  'address',
  'legacyRouter',
  'budget',
  'inventory',
  'timelock',
  'proposer',
  'launchFeed',
  'guardian'
]

export async function verifyTreasury(client, config, blockNumber) {
  const t = config.treasury,
    p = config.protocol
  const read = (address, abi, functionName, args = []) =>
    client.readContract({ address, abi, functionName, args, blockNumber })
  const matches = [
    ['puppy', p.pup],
    ['doge', p.wrappedDoge],
    ['legacyRouter', t.legacyRouter],
    ['governance', t.timelock],
    ['guardian', t.guardian],
    ['inventory', t.inventory],
    ['budget', t.budget],
    ['router', config.router],
    ['pair', config.pools[0].address]
  ].map(([name, expected]) => [t.address, treasuryAbi, name, expected])
  matches.push(
    [t.budget, budgetAbi, 'manager', t.address],
    [t.budget, budgetAbi, 'token', p.pup],
    [t.budget, budgetAbi, 'voter', p.voter],
    [t.budget, budgetAbi, 'governance', t.timelock],
    [t.inventory, wiringAbi, 'manager', t.address],
    [t.inventory, wiringAbi, 'token', p.pup],
    [p.voter, wiringAbi, 'minter', t.budget],
    [p.rewardsDistributor, wiringAbi, 'minter', t.budget],
    [config.pools[0].address, wiringAbi, 'treasury', t.address],
    [t.launchFeed, wiringAbi, 'asset', p.pup],
    [t.launchFeed, wiringAbi, 'quoteAsset', p.wrappedDoge],
    [t.launchFeed, wiringAbi, 'council', t.proposer]
  )
  for (let i = 0; i < matches.length; i += 5) {
    await Promise.all(
      matches.slice(i, i + 5).map(async ([address, abi, name, expected]) => {
        if (getAddress(await read(address, abi, name)) !== expected)
          throw Error('Treasury wiring differs at ' + name + '.')
      })
    )
  }
  const [registry, legacyRegistry, supply, symbol, owners, threshold, delay, proposerRole, reserve, custody] =
    await Promise.all([
      read(config.router, wiringAbi, 'factoryRegistry'),
      read(t.legacyRouter, wiringAbi, 'factoryRegistry'),
      read(p.pup, erc20Abi, 'totalSupply'),
      read(p.pup, erc20Abi, 'symbol'),
      read(t.proposer, wiringAbi, 'getOwners'),
      read(t.proposer, wiringAbi, 'getThreshold'),
      read(t.timelock, wiringAbi, 'getMinDelay'),
      read(t.timelock, wiringAbi, 'PROPOSER_ROLE'),
      read(t.address, treasuryAbi, 'reserve'),
      read(t.address, treasuryAbi, 'polCustody')
    ])
  const [registered, authorized, reserveManager, custodyManager] = await Promise.all([
    read(registry, wiringAbi, 'isPoolFactoryApproved', [config.factory]),
    read(t.timelock, wiringAbi, 'hasRole', [proposerRole, t.proposer]),
    read(reserve, wiringAbi, 'manager'),
    read(custody, wiringAbi, 'manager')
  ])
  if (
    getAddress(registry) !== getAddress(legacyRegistry) ||
    !registered ||
    !authorized ||
    !delay ||
    delay < 172800n ||
    owners.length !== 3 ||
    owners.some((owner) => owner.toLowerCase() === zeroAddress) ||
    new Set(owners.map((owner) => owner.toLowerCase())).size !== 3 ||
    threshold !== 2n ||
    getAddress(reserveManager) !== t.address ||
    getAddress(custodyManager) !== t.address ||
    getAddress(reserve) === getAddress(custody) ||
    supply !== 100_000_000n * 10n ** 18n ||
    symbol !== 'PUPPY'
  )
    throw Error('Treasury policy or custody differs from the release.')
}

export function perMillion(doge, supply) {
  if (supply <= 0n) throw Error('Missing token supply.')
  return (doge * (1_000_000n * 10n ** 18n)) / supply
}
