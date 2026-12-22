import { budgetAbi } from './treasury.js'
import { createTreasuryDesk } from './treasury-desk.js'
import { erc20Abi } from 'viem'
import { amountUnits, explorer, floorAfterSlippage, slippageBps } from './order.js'
import {
  demoAbi,
  distributorAbi,
  escrowAbi,
  factoryAbi,
  gaugeAbi,
  poolAbi,
  readable,
  rewardAbi,
  routerAbi,
  voterAbi,
  voteWindow,
  WEEK
} from './protocol.js'

const $ = (id) => document.getElementById(id)
const positionLabels = {
  stake: 'Stake LP tokens',
  unstake: 'Unstake LP tokens',
  remove: 'Remove liquidity',
  fees: 'Claim trading fees',
  rewards: 'Claim emissions'
}
const voteLabels = {
  vote: 'Vote for pool',
  reset: 'Clear votes',
  fees: 'Claim voter fees',
  bribes: 'Claim voting incentives',
  rebase: 'Claim rebase'
}

function node(tag, text, className) {
  const element = document.createElement(tag)
  if (text !== undefined) element.textContent = text
  if (className) element.className = className
  return element
}

function button(label, action) {
  const element = node('button', label)
  element.type = 'button'
  element.addEventListener('click', action)
  return element
}

export function createDesk({ client, state, run, selectMarket, notify }) {
  const treasury = createTreasuryDesk(client, state, run)
  const symbol = () => state().deployment?.treasury ? 'PUPPY' : 'PUP'
  const voteLabel = action => action === 'unlock' ? 'Withdraw locked ' + symbol() : voteLabels[action]
  let page = ''
  let revision = 0
  let quoteId = 0
  let lockRead = 0
  let removal
  let allocationAvailable = false
  let installed
  let lockTimer
  let quoteTimer
  const read = (address, abi, functionName, args = [], blockNumber) =>
    client.readContract({ address, abi, functionName, args, blockNumber })
  const token = (address) => state().deployment.tokens.find((t) => t.address === address)
  const name = (pool) => pool.tokens.map((a) => token(a).symbol).join(' / ')
  const selected = (id) => state().deployment?.pools?.find((p) => p.address === $(id).value)
  const allFields = [
    'position-pool',
    'position-action',
    'position-amount',
    'withdraw-slippage',
    'withdraw-native',
    'lock-amount',
    'lock-duration',
    'lock-id',
    'vote-action',
    'vote-pool'
  ]

  function controls() {
    const { deployment, busy } = state()
    const active = Boolean(deployment?.protocol)
    treasury.controls()
    $('allocation-claim').disabled = !active || busy || !allocationAvailable
    for (const id of allFields) $(id).disabled = !active || busy
    const action = $('position-action').value
    $('position-submit').disabled =
      !active || busy || !selected('position-pool') || (action === 'remove' && !removal)
    $('lock-submit').disabled = $('vote-submit').disabled = !active || busy
    $('distribute').disabled = !active || busy || deployment?.pools?.length === 0
    for (const el of $('faucet-list').querySelectorAll('button'))
      el.disabled = !active || busy || el.dataset.claimed === 'true'
    $('position-submit').textContent = positionLabels[action]
    $('position-amount-field').hidden = !['stake', 'unstake', 'remove'].includes(action)
    $('withdraw-slippage-field').hidden = action !== 'remove'
    $('withdraw-native-field').hidden =
      action !== 'remove' || !selected('position-pool')?.tokens.includes(deployment?.protocol?.wrappedDoge)
    $('vote-pool-field').hidden = !['vote', 'fees', 'bribes'].includes($('vote-action').value)
    $('vote-submit').textContent = voteLabel($('vote-action').value)
  }

  function install() {
    const { deployment } = state()
    if (!deployment?.protocol || installed === deployment) return
    installed = deployment
    for (const id of ['position-pool', 'vote-pool']) {
      $(id).replaceChildren(...deployment.pools.map((p) => new Option(name(p), p.address)))
    }
  }

  function go() {
    const hash = location.hash.slice(1)
    const next = ['pools', 'vote', 'faucet', 'treasury'].includes(hash) ? hash : 'swap'
    for (const section of document.querySelectorAll('[data-page]')) section.hidden = section.dataset.page !== next
    for (const link of document.querySelectorAll('.main-nav a')) {
      if (link.hash === '#' + next) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    if (page && page !== next) $('workspace').focus({ preventScroll: true })
    page = next
    refresh()
  }

  function openMarket(pool, mode) {
    selectMarket(pool, mode)
    location.hash = 'swap'
    $('amount-a').focus({ preventScroll: true })
  }

  async function marketCard(pool, block, account, totalWeight) {
    const { deployment } = state()
    const [reserves, fee, alive, rate, finish, weight, totalStaked, ...position] = await Promise.all([
      read(
        deployment.router,
        routerAbi,
        'getReserves',
        [...pool.tokens, pool.stable, deployment.factory],
        block.number
      ),
      read(deployment.factory, factoryAbi, 'getFee', [pool.address, pool.stable], block.number),
      read(deployment.protocol.voter, voterAbi, 'isAlive', [pool.gauge], block.number),
      read(pool.gauge, gaugeAbi, 'rewardRate', [], block.number),
      read(pool.gauge, gaugeAbi, 'periodFinish', [], block.number),
      read(deployment.protocol.voter, voterAbi, 'weights', [pool.address], block.number),
      read(pool.gauge, gaugeAbi, 'totalSupply', [], block.number),
      ...(account
        ? [
            read(pool.address, erc20Abi, 'balanceOf', [account], block.number),
            read(pool.gauge, gaugeAbi, 'balanceOf', [account], block.number),
            read(pool.gauge, gaugeAbi, 'earned', [account], block.number)
          ]
        : [])
    ])
    const card = node('article', undefined, 'pool-card' + (pool.stable ? ' stable' : ''))
    card.append(
      node('h2', name(pool)),
      node(
        'p',
        (pool.stable ? 'Stable curve' : 'Volatile curve') + ' · ' + readable(fee, 2, 2) + '% swap fee',
        'detail-line'
      )
    )
    const details = node('dl')
    function row(label, value) {
      details.append(node('dt', label), node('dd', value))
    }
    pool.tokens.forEach((a, i) => row(token(a).symbol + ' reserve', readable(reserves[i], token(a).decimals)))
    row(
      'Pool emissions',
      alive && finish > block.timestamp ? readable(rate * 86400n, 18) + ' ' + symbol() + '/day' : '0 ' + symbol() + '/day'
    )
    row('LP staked in gauge', readable(totalStaked, 18))
    row(
      'Share of gauge votes',
      totalWeight ? readable((weight * 10000n) / totalWeight, 2, 2) + '%' : 'No votes yet'
    )
    if (account) {
      row('LP in wallet', readable(position[0], 18))
      row('LP staked', readable(position[1], 18))
      row('Earned ' + symbol(), readable(position[2], 18))
    }
    const links = node('div', undefined, 'card-actions')
    const poolLink = node('a', 'Contract ↗')
    poolLink.href = explorer + '/address/' + pool.address
    poolLink.target = '_blank'
    poolLink.rel = 'noopener noreferrer'
    links.append(
      button('Swap', () => openMarket(pool, 'swap')),
      button('Add liquidity', () => openMarket(pool, 'liquidity')),
      poolLink
    )
    card.append(details, links)
    return card
  }

  async function faucetCard(address, owner, blockNumber) {
    const t = token(address)
    const [amount, claimed] = await Promise.all([
      read(address, demoAbi, 'claimAmount', [], blockNumber),
      owner ? read(address, demoAbi, 'hasClaimed', [owner], blockNumber) : false
    ])
    const card = node('article', undefined, 'pool-card stable')
    const claim = button(claimed ? 'Already claimed' : 'Claim ' + t.symbol, () =>
      run('Claim ' + t.symbol, async (tx) => {
        if (await read(address, demoAbi, 'hasClaimed', [tx.owner]))
          throw Error('This wallet already claimed ' + t.symbol + '.')
        await tx.write(address, demoAbi, 'claim', [])
      })
    )
    claim.dataset.claimed = String(claimed)
    const actions = node('div', undefined, 'card-actions')
    actions.append(claim)
    card.append(
      node('h2', t.symbol),
      node('p', readable(amount, t.decimals) + ' tokens per wallet', 'detail-line'),
      actions
    )
    return card
  }

  async function refresh() {
    install()
    controls()
    const id = ++revision
    const { deployment, account } = state()
    if (!deployment?.protocol || state().busy || page === 'swap') return
    try {
      const block = await client.getBlock()
      if (page === 'pools') {
        const totalWeight = await read(deployment.protocol.voter, voterAbi, 'totalWeight', [], block.number)
        const cards = await Promise.all(
          deployment.pools.map((pool) => marketCard(pool, block, account, totalWeight))
        )
        if (id === revision) {
          $('market-list').replaceChildren(...cards)
          $('market-block').textContent =
            'Block ' +
            block.number.toLocaleString('en-US') +
            ' · ' +
            new Date(Number(block.timestamp) * 1000).toISOString().slice(11, 19) +
            ' UTC'
          $('market-block').dataset.block = block.number.toString()
          $('market-block').hidden = false
          await refreshWithdrawal()
        }
      } else if (page === 'treasury' && deployment.treasury) {
        const data = await treasury.snapshot(deployment,block)
        if (id === revision) treasury.display(deployment,block,data)
      } else if (page === 'faucet') {
        const cards = await Promise.all(deployment.demoTokens.map((a) => faucetCard(a, account, block.number)))
        if (deployment.treasury) {
          const addr = deployment.treasury.budget
          const card = node('article', undefined, 'pool-card')
          const epoch = block.timestamp - block.timestamp % WEEK
          const [start,used,root,claimed,allocated] = await Promise.all([
            read(addr,budgetAbi,'start',[],block.number),read(addr,budgetAbi,'faucetClaimedInWeek',[epoch],block.number),
            read(addr,budgetAbi,'distributionRoot',[epoch],block.number),
            account && read(addr,budgetAbi,'hasClaimed',[account],block.number),
            account && read(addr,budgetAbi,'hasClaimedAllocation',[epoch,account],block.number)
          ])
          const open = epoch < start + 100n * WEEK
          const available = open && used < 5n * 10n**18n
          if (id === revision) {
            const published = open && !/^0x0+$/.test(root)
            allocationAvailable = published && !allocated
            $('allocation-panel').hidden = !published
            $('allocation-epoch').textContent = 'Epoch ' + epoch + ' · allocation root ' + root
          }
          const claim = button(claimed ? 'Already claimed' : !available ? 'Faucet closed this epoch' : 'Claim test PUPPY', () => run('Claim test PUPPY',
            tx => tx.write(addr,budgetAbi,'claim',[])))
          claim.dataset.claimed = String(Boolean(claimed) || !available)
          const actions = node('div',undefined,'card-actions')
          actions.append(claim)
          card.append(node('h2','PUPPY'),node('p','0.1 PUPPY per wallet · 5 PUPPY weekly faucet budget','detail-line'),actions)
          cards.push(card)
        }
        if (id === revision) $('faucet-list').replaceChildren(...cards)
      } else if (page === 'vote') {
        const escrow = deployment.protocol.votingEscrow
        const count = account ? await read(escrow, escrowAbi, 'balanceOf', [account], block.number) : 0n
        // Large holders can enter any token ID directly.
        const ids = await Promise.all(
          Array.from({ length: Number(count > 20n ? 20n : count) }, (_, i) =>
            read(escrow, escrowAbi, 'ownerToNFTokenIdList', [account, BigInt(i)], block.number)
          )
        )
        if (id === revision) {
          $('lock-ids').replaceChildren(...ids.map((n) => new Option(n.toString(), n.toString())))
          if (!$('lock-id').value && ids.length) $('lock-id').value = ids[0].toString()
          await refreshLock()
        }
      }
    } catch (error) {
      if (id === revision && page === 'treasury') treasury.invalidate()
      if (id === revision) notify('Could not refresh this view. ' + (error.shortMessage || error.message), true)
    } finally {
      if (id === revision) controls()
    }
  }

  async function refreshWithdrawal() {
    const id = ++quoteId
    removal = undefined
    const preview = $('position-preview')
    preview.textContent = ''
    controls()
    const pool = selected('position-pool')
    if (!pool || $('position-action').value !== 'remove' || !$('position-amount').value) return
    try {
      const { deployment } = state()
      const amount = amountUnits($('position-amount').value, 18)
      const bps = slippageBps($('withdraw-slippage').value)
      const out = await read(deployment.router, routerAbi, 'quoteRemoveLiquidity', [
        ...pool.tokens,
        pool.stable,
        deployment.factory,
        amount
      ])
      const mins = out.map((n) => floorAfterSlippage(n, bps))
      if (id !== quoteId) return
      const wrapper = deployment.protocol.wrappedDoge
      const nativeIndex = $('withdraw-native').checked ? pool.tokens.indexOf(wrapper) : -1
      removal = { pool: pool.address, amount, mins, nativeIndex }
      preview.textContent =
        'Minimum withdrawal · ' +
        mins
          .map(
            (n, i) =>
              readable(n, token(pool.tokens[i]).decimals) +
              ' ' +
              (i === nativeIndex ? 'DOGE' : token(pool.tokens[i]).symbol)
          )
          .join(' + ')
    } catch (e) {
      if (id === quoteId) preview.textContent = e.shortMessage || e.message
    }
    controls()
  }
  function scheduleWithdrawal() {
    ++quoteId
    removal = undefined
    controls()
    $('position-preview').textContent = ''
    clearTimeout(quoteTimer)
    quoteTimer = setTimeout(refreshWithdrawal, 180)
  }

  async function refreshLock() {
    const id = ++lockRead
    const { deployment } = state()
    const raw = $('lock-id').value.trim()
    $('lock-summary').textContent = ''
    if (!deployment?.protocol || !/^[1-9][0-9]*$/.test(raw)) return
    try {
      const p = deployment.protocol,
        lock = BigInt(raw)
      const [data, power] = await Promise.all([
        read(p.votingEscrow, escrowAbi, 'locked', [lock]),
        read(p.votingEscrow, escrowAbi, 'balanceOfNFT', [lock])
      ])
      if (id !== lockRead) return
      $('lock-summary').textContent =
        readable(data[0], 18) +
        ' ' + symbol() + ' locked · ' +
        readable(power, 18) +
        ' ve' + symbol() + ' · ' +
        (data[2]
          ? 'Permanent lock'
          : data[1]
            ? 'Unlocks ' + new Date(Number(data[1]) * 1000).toISOString().slice(0, 10) + ' UTC'
            : 'No active lock')
    } catch (e) {
      if (id === lockRead) $('lock-summary').textContent = e.shortMessage || e.message
    }
  }

  $('position-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const pool = selected('position-pool'),
      action = $('position-action').value,
      quote = removal
    if (!pool) return
    run(positionLabels[action], async (tx) => {
      const { deployment } = state()
      if (action === 'fees') return tx.write(pool.address, poolAbi, 'claimFees', [])
      if (action === 'rewards') return tx.write(pool.gauge, gaugeAbi, 'getReward', [tx.owner])
      const amount = amountUnits($('position-amount').value, 18)
      if (action === 'unstake') return tx.write(pool.gauge, gaugeAbi, 'withdraw', [amount])
      if (action === 'stake') {
        if (!(await read(deployment.protocol.voter, voterAbi, 'isAlive', [pool.gauge])))
          throw Error('Staking is closed for this gauge.')
        await tx.approve(pool.address, pool.gauge, amount, 'LP tokens')
        return tx.write(pool.gauge, gaugeAbi, 'deposit', [amount])
      }
      if (!quote || quote.pool !== pool.address || quote.amount !== amount)
        throw Error('Refresh the withdrawal estimate.')
      await tx.approve(pool.address, deployment.router, amount, 'LP tokens')
      const deadline = await tx.deadline()
      if (quote.nativeIndex !== -1) {
        const other = 1 - quote.nativeIndex
        return tx.write(deployment.router, routerAbi, 'removeLiquidityETH', [
          pool.tokens[other],
          pool.stable,
          amount,
          quote.mins[other],
          quote.mins[quote.nativeIndex],
          tx.owner,
          deadline
        ])
      }
      await tx.write(deployment.router, routerAbi, 'removeLiquidity', [
        ...pool.tokens,
        pool.stable,
        amount,
        ...quote.mins,
        tx.owner,
        deadline
      ])
    })
  })
  $('distribute').addEventListener('click', () =>
    run('Distribute epoch emissions', async (tx) => {
      const { deployment } = state()
      const gauges = deployment.pools.map((pool) => pool.gauge)
      await tx.write(deployment.protocol.voter, voterAbi, 'distribute', [gauges])
    })
  )
  $('lock-form').addEventListener('submit', (e) => {
    e.preventDefault()
    run('Create ve' + symbol() + ' lock', async (tx) => {
      const p = state().deployment.protocol
      const amount = amountUnits($('lock-amount').value, token(p.pup).decimals)
      const duration = BigInt($('lock-duration').value) * WEEK
      await tx.approve(p.pup, p.votingEscrow, amount, symbol())
      await tx.write(p.votingEscrow, escrowAbi, 'createLock', [amount, duration])
    })
  })
  $('vote-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const action = $('vote-action').value
    run(voteLabel(action), async (tx) => {
      const p = state().deployment.protocol,
        pool = selected('vote-pool')
      const value = $('lock-id').value.trim()
      if (!/^[1-9][0-9]*$/.test(value)) throw Error('Enter a positive voting lock ID.')
      const id = BigInt(value)
      if ((await read(p.votingEscrow, escrowAbi, 'ownerOf', [id])) !== tx.owner)
        throw Error('Select a lock owned by your connected account.')
      if (action === 'rebase') return tx.write(p.rewardsDistributor, distributorAbi, 'claim', [id])
      if (action === 'unlock') return tx.write(p.votingEscrow, escrowAbi, 'withdraw', [id])
      if (action === 'vote' || action === 'reset') {
        const [block, last, exempt] = await Promise.all([
          client.getBlock(),
          read(p.voter, voterAbi, 'lastVoted', [id]),
          read(p.voter, voterAbi, 'isWhitelistedNFT', [id])
        ])
        const reason = voteWindow(block.timestamp, last, exempt || action === 'reset')
        if (reason) throw Error(reason)
        if (action === 'reset') return tx.write(p.voter, voterAbi, 'reset', [id])
        if (!pool) throw Error('Select a pool.')
        return tx.write(p.voter, voterAbi, 'vote', [id, [pool.address], [1n]])
      }
      if (!pool) throw Error('Select the pool that earned the reward.')
      const fees = action === 'fees'
      const source = await read(p.voter, voterAbi, fees ? 'gaugeToFees' : 'gaugeToBribe', [pool.gauge])
      const count = await read(source, rewardAbi, 'rewardsListLength')
      if (!count) throw Error('No reward tokens are registered for this pool.')
      // Each wallet approval covers one bounded claim. Anyone can register numerous incentives.
      for (let offset = 0n; offset < count; offset += 16n) {
        const batch = Number(count - offset > 16n ? 16n : count - offset)
        const addresses = await Promise.all(
          Array.from({ length: batch }, (_, i) => read(source, rewardAbi, 'rewards', [offset + BigInt(i)]))
        )
        await tx.write(p.voter, voterAbi, fees ? 'claimFees' : 'claimBribes', [[source], [addresses], id])
      }
    })
  })
  for (const id of ['position-action', 'position-pool', 'position-amount', 'withdraw-slippage', 'withdraw-native'])
    $(id).addEventListener('input', scheduleWithdrawal)
  $('vote-action').addEventListener('change', controls)
  $('lock-id').addEventListener('input', () => {
    ++lockRead
    clearTimeout(lockTimer)
    lockTimer = setTimeout(refreshLock, 200)
  })
  $('allocation-form').addEventListener('submit', event => {
    event.preventDefault()
    run('Claim PUPPY allocation', async tx => {
      const amount = amountUnits($('allocation-amount').value, 18)
      const proof = JSON.parse($('allocation-proof').value)
      if (!Array.isArray(proof) || proof.length > 256 || proof.some(item => typeof item !== 'string' || !/^0x[0-9a-f]{64}$/i.test(item)))
        throw Error('Enter the published JSON array of proof hashes.')
      await tx.write(state().deployment.treasury.budget,budgetAbi,'claimAllocation',[amount,proof],undefined,'Claim allocation')
    })
  })
  window.addEventListener('hashchange', go)
  return {
    go,
    controls,
    refresh,
    resetAccount() {
      ++revision
      ++lockRead
      ++quoteId
      removal = undefined
      allocationAvailable = false
      $('lock-id').value = ''
      $('lock-summary').textContent = ''
      $('lock-ids').replaceChildren()
      $('market-list').replaceChildren()
      $('faucet-list').replaceChildren()
    }
  }
}
