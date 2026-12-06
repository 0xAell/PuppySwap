import { createWalletClient, custom, encodeFunctionData, erc20Abi, getAddress } from 'viem'

export function transactionSession({ owner, provider, client, chain, router, notify, receiptLink }) {
  const wallet = createWalletClient({ account: owner, chain, transport: custom(provider) })
  async function checkAccount() {
    const [accounts, id] = await Promise.all([
      provider.request({ method: 'eth_accounts' }),
      provider.request({ method: 'eth_chainId' })
    ])
    if (!accounts[0] || getAddress(accounts[0]) !== owner || Number(id) !== chain.id)
      throw Error('Your account or network changed. Review the action again.')
  }
  async function write(address, abi, functionName, args, value, label = functionName) {
    await checkAccount()
    const simulation = await client.simulateContract({
      address,
      abi,
      functionName,
      args,
      ...(value !== undefined ? { value } : {}),
      account: owner
    })
    if (functionName === 'approve' && simulation.result !== true) throw Error('The token rejected the approval.')
    const [estimate, block] = await Promise.all([
      client.estimateContractGas(simulation.request),
      client.getBlock()
    ])
    // A later block can initialize cumulative prices and append a three-slot pool observation.
    const buffer = estimate / 4n + (address === router ? 125_000n : 0n)
    const gas = estimate + buffer > block.gasLimit ? block.gasLimit : estimate + buffer
    await checkAccount()
    notify('Review ' + label + ' in your wallet.')
    const hash = await wallet.writeContract({ ...simulation.request, gas })
    receiptLink(hash)
    notify('Submitted ' + label + '. Waiting for confirmation.')
    const receipt = await client.waitForTransactionReceipt({
      hash,
      timeout: 180_000,
      onReplaced: (replacement) => {
        receiptLink(replacement.transactionReceipt.transactionHash)
        if (replacement.reason !== 'repriced') notify('The transaction was replaced in your wallet.')
      }
    })
    const signed = await client.getTransaction({ hash: receipt.transactionHash })
    if (receipt.status !== 'success') throw Error(label + ' reverted. Open its receipt for details.')
    const data = encodeFunctionData({ abi, functionName, args })
    if (
      signed.from.toLowerCase() !== owner.toLowerCase() ||
      signed.to?.toLowerCase() !== address.toLowerCase() ||
      signed.input.toLowerCase() !== data.toLowerCase() ||
      signed.value !== (value ?? 0n)
    )
      throw Error('The wallet replaced this action with a different transaction.')
    return receipt
  }
  async function approve(token, spender, amount, symbol) {
    const allowance = await client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [owner, spender]
    })
    if (allowance < amount)
      await write(token, erc20Abi, 'approve', [spender, amount], undefined, 'Approve ' + symbol)
  }
  const deadline = async () => (await client.getBlock()).timestamp + 180n
  return { owner, write, approve, deadline }
}
