import { erc20Abi, zeroAddress } from 'viem'
import { explorer } from './order.js'
import { readable } from './protocol.js'
import { treasuryAbi, feedAbi, perMillion, reserveAbi } from './treasury.js'

const $ = (id) => document.getElementById(id)
const units = (value) => readable(value, 18, 9)
function showRows(id, entries) {
  const nodes = entries.flatMap(([label, value]) => {
    const name = document.createElement('dt'),
      amount = document.createElement('dd')
    name.textContent = label
    amount.textContent = value
    return [name, amount]
  })
  $(id).replaceChildren(...nodes)
}

export function createTreasuryDesk(client, state, run) {
  let latest
  const read = (address, abi, functionName, args, blockNumber) =>
    client.readContract({ address, abi, functionName, args, blockNumber })

  function controls() {
    const disabled = !state().deployment?.treasury || !latest || state().busy
    $('treasury-settle').disabled = disabled || !latest?.unsettled
    $('treasury-claim').disabled = disabled
    $('treasury-add').disabled = disabled || !latest?.matchingReady
    $('treasury-convert').disabled = disabled || !latest?.conversionReady
  }

  async function snapshot(config, block) {
    const t = config.treasury,
      p = config.protocol
    const query = (address, abi, fn, args = []) => read(address, abi, fn, args, block.number)
    const [
      backing,
      settled,
      seed,
      paused,
      route,
      pendingToken,
      wrappedBalance,
      nativeBalance,
      reserves,
      first,
      inventory
    ] = await Promise.all([
      query(t.address, treasuryAbi, 'backing'),
      query(t.address, treasuryAbi, 'totalSettled'),
      query(t.address, treasuryAbi, 'seedDoge'),
      query(t.address, treasuryAbi, 'paused'),
      query(t.address, treasuryAbi, 'routes', [p.pup]),
      query(p.pup, erc20Abi, 'balanceOf', [t.address]),
      query(p.wrappedDoge, erc20Abi, 'balanceOf', [t.address]),
      client.getBalance({ address: t.address, blockNumber: block.number }),
      query(config.pools[0].address, reserveAbi, 'getReserves'),
      query(config.pools[0].address, reserveAbi, 'token0'),
      query(p.pup, erc20Abi, 'balanceOf', [t.inventory])
    ])
    const [liquid, staging, inPool, supply] = backing
    const report =
      route[1] === zeroAddress ? null : await query(route[1], feedAbi, 'latestRoundData').catch(() => null)
    const fresh = Boolean(
      report &&
        report[1] > 0n &&
        report[3] > 0n &&
        report[3] <= block.timestamp &&
        block.timestamp - report[3] <= 900n
    )
    const cap = (first.toLowerCase() === p.pup.toLowerCase() ? reserves[0] : reserves[1]) / 200n
    const convertible = pendingToken < cap ? pendingToken : cap
    const check = async (name, args, amount) => {
      if (paused || !fresh || !amount) return false
      try {
        await client.simulateContract({
          address: t.address,
          abi: treasuryAbi,
          functionName: name,
          args,
          blockNumber: block.number
        })
        return true
      } catch {
        return false
      }
    }
    const deadline = block.timestamp + 300n
    const [matchingReady, conversionReady] = await Promise.all([
      check('addPOL', [staging, deadline], staging),
      check('convert', [p.pup, convertible, deadline], convertible)
    ])
    return {
      liquid,
      staging,
      inPool,
      supply,
      settled,
      seed,
      pendingToken,
      inventory,
      fresh,
      paused,
      matchingReady,
      conversionReady,
      convertible,
      unsettled: wrappedBalance + nativeBalance - staging
    }
  }

  function display(config, block, data) {
    latest = data
    $('treasury-policy').hidden = true
    $('treasury-live').hidden = false
    $('treasury-explorer').hidden = false
    $('treasury-explorer').href = explorer + '/address/' + config.treasury.address
    $('treasury-state').textContent =
      'Verified at block ' + block.number.toLocaleString() + ' · amounts in test DOGE'
    showRows('treasury-backing', [
      ['Liquid reserve', units(data.liquid)],
      ['Awaiting a POL match', units(data.staging)],
      ['DOGE inside POL', units(data.inPool)],
      ['Liquid DOGE per 1M PUPPY', units(perMillion(data.liquid, data.supply))],
      ['Total DOGE per 1M PUPPY', units(perMillion(data.liquid + data.staging + data.inPool, data.supply))]
    ])
    showRows('treasury-income', [
      ['Settled DOGE, including donations', units(data.settled)],
      ['Initial DOGE seed', units(data.seed)],
      ['DOGE awaiting settlement', units(data.unsettled)],
      ['PUPPY fees awaiting conversion', units(data.pendingToken)],
      ['Matching inventory (PUPPY)', units(data.inventory)],
      ['Fixed supply (PUPPY)', units(data.supply)]
    ])
    $('treasury-reference').textContent = data.paused
      ? 'Governance paused conversions and liquidity additions.'
      : data.fresh
        ? 'Fresh reference. Available actions passed the onchain price, balance and liquidity checks at this block.'
        : 'Waiting for a fresh independent DOGE price. Fees accumulate while conversions and matching wait.'
    controls()
  }

  function invalidate() {
    latest = undefined
    controls()
    $('treasury-state').textContent = 'Treasury state is unavailable. Refresh to read it again.'
  }

  for (const [id, name, label] of [
    ['settle', 'settle', 'Settle DOGE'],
    ['claim', 'claimPOLFees', 'Collect LP fees'],
    ['add', 'addPOL', 'Add matched liquidity'],
    ['convert', 'convert', 'Convert PUPPY fees']
  ]) {
    $('treasury-' + id).addEventListener('click', () =>
      run(label, async (tx) => {
        const config = state().deployment
        if (!config?.treasury) throw Error('Select the verified PUPPY series.')
        const data = await snapshot(config, await client.getBlock())
        const args =
          name === 'addPOL'
            ? [data.staging, await tx.deadline()]
            : name === 'convert'
              ? [config.protocol.pup, data.convertible, await tx.deadline()]
              : []
        await tx.write(config.treasury.address, treasuryAbi, name, args, undefined, label)
      })
    )
  }
  return { controls, snapshot, display, invalidate }
}
