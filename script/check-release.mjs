// SPDX-License-Identifier: GPL-3.0-or-later
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { chainId, chikyuGenesis, rpcUrl, validateDeployment } from '../app/src/order.js'
import { verifyProtocol } from '../app/src/protocol.js'

const { createPublicClient, http } = createRequire(new URL('../app/package.json', import.meta.url))('viem')
async function optional(path) {
  try {
    return JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return undefined
    throw err
  }
}
const [raw, record] = await Promise.all([
  optional('../app/public/deployment.json'),
  optional('../deployments/dogeos-testnet.json')
])
if (!raw && !record) {
  if (process.argv.includes('--require-live')) throw Error('No deployment record has been published.')
  console.log('Preview build. No deployment record is present.')
} else {
  if (!raw || !record || !record.transactions?.length || record.chainId !== chainId)
    throw Error('Incomplete launch evidence.')
  const config = validateDeployment(raw)
  const client = createPublicClient({
    transport: http(rpcUrl, { batch: { wait: 25, batchSize: 8 }, retryCount: 4 })
  })
  const [network, genesis, block] = await Promise.all([
    client.getChainId(),
    client.getBlock({ blockNumber: 0n }),
    client.getBlock({ blockNumber: BigInt(record.verifiedAt.blockNumber) })
  ])
  if (network !== chainId || genesis.hash !== chikyuGenesis || block.hash !== record.verifiedAt.blockHash)
    throw Error('Release block does not match public Chikyū.')
  if (
    config.router !== record.contracts.router ||
    config.factory !== record.contracts.poolFactory ||
    JSON.stringify(raw.pools) !== JSON.stringify(record.pools) ||
    JSON.stringify(raw.tokens) !== JSON.stringify(record.tokens)
  )
    throw Error('App and deployment record differ.')
  if (
    !config.protocol ||
    Object.entries(config.protocol).some(([key, address]) => address !== record.contracts[key])
  )
    throw Error('Protocol addresses differ from the verified record.')
  const expectedFaucets = [record.contracts.demoUsd, record.contracts.demoUsdc].filter(Boolean)
  if (JSON.stringify(config.demoTokens) !== JSON.stringify(expectedFaucets))
    throw Error('Faucet addresses differ from the verified record.')
  await verifyProtocol(client, config)
  for (let i = 0; i < record.transactions.length; i += 4) {
    await Promise.all(
      record.transactions.slice(i, i + 4).map(async (tx) => {
        const receipt = await client.getTransactionReceipt({ hash: tx.hash })
        if (
          receipt.status !== 'success' ||
          receipt.blockHash !== tx.blockHash ||
          receipt.from.toLowerCase() !== record.deployer.toLowerCase()
        )
          throw Error('Receipt mismatch for ' + tx.hash)
      })
    )
  }
  console.log(
    'Verified ' + record.transactions.length + ' receipts and ' + config.pools.length + ' testnet pools.'
  )
}
