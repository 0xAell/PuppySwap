// EIP-6963 providers may coexist even when the browser only exposes one legacy window.ethereum.
export function discoverWallets(dialog, choices, onChange) {
  const announced = new Map()
  let selected
  function change() {
    onChange()
  }
  function select(provider) {
    if (provider === selected) return provider
    for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) {
      selected?.removeListener?.(event, change)
      provider?.on?.(event, change)
    }
    selected = provider
    return provider
  }
  function accept(event) {
    const { info, provider } = event.detail || {}
    if (!provider?.request || !info?.uuid || !info.name || announced.has(provider)) return
    announced.set(provider, String(info.name).slice(0, 72))
  }
  window.addEventListener('eip6963:announceProvider', accept)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  function entries() {
    if (announced.size) return [...announced]
    return window.ethereum?.request ? [[window.ethereum, 'Browser wallet']] : []
  }
  function current() {
    const wallets = entries()
    return selected || (wallets.length === 1 ? select(wallets[0][0]) : undefined)
  }
  async function choose(reselect = false) {
    if (!reselect && current()) return selected
    const wallets = entries()
    if (!wallets.length)
      throw Error('Open PuppySwap in an EVM wallet browser or connect a browser wallet extension.')
    if (wallets.length === 1) return select(wallets[0][0])
    choices.replaceChildren(
      ...wallets.map(([, name], index) => {
        const button = document.createElement('button')
        button.value = String(index)
        button.textContent = name
        return button
      })
    )
    dialog.returnValue = ''
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }))
    dialog.showModal()
    await closed
    if (!/^\d+$/.test(dialog.returnValue)) throw Error('Wallet selection cancelled.')
    return select(wallets[Number(dialog.returnValue)][0])
  }
  return { current, choose }
}
