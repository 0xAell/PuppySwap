import { getAddress } from 'viem'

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

export function createWalletController({
  wallets,
  chain,
  rpcUrl,
  explorer,
  canConnect,
  isBusy,
  setBusy,
  resetViews,
  refreshViews,
  updateAction,
  clearStatus,
  showError
}) {
  let account
  let walletChain
  let changedWhileBusy = false

  async function syncViews() {
    changedWhileBusy = false
    await refreshViews()
  }

  function injected() {
    const provider = wallets.current()
    if (!provider?.request) throw new Error('Choose an EVM wallet to continue.')
    return provider
  }

  async function readState(ask = false) {
    const provider = injected()
    const [accounts, network] = await Promise.all([
      provider.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' }),
      provider.request({ method: 'eth_chainId' })
    ])
    account = accounts?.[0] ? getAddress(accounts[0]) : undefined
    walletChain = Number(network)
  }

  async function handleProviderChange() {
    resetViews()
    account = undefined
    walletChain = undefined
    if (isBusy()) changedWhileBusy = true
    let failure
    try {
      await readState()
    } catch (error) {
      failure = error
    } finally {
      updateAction()
    }
    if (!isBusy()) {
      await syncViews()
      if (failure) showError(failure, false)
    } else if (failure) {
      showError(failure, false)
    }
  }

  async function connect(reselect = false) {
    if (!canConnect() || isBusy()) return
    setBusy(true)
    updateAction()
    const beforeAccount = account
    const beforeChain = walletChain
    let reset = false
    let failure
    try {
      const previous = wallets.current()
      const provider = await wallets.choose(reselect)
      if (provider !== previous) {
        reset = true
        account = undefined
        walletChain = undefined
        resetViews()
      }
      await readState(!account)
      if (walletChain !== chain.id) {
        const chainIdHex = '0x' + chain.id.toString(16)
        try {
          await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] })
        } catch (error) {
          if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error
          await provider.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: chainIdHex,
                chainName: chain.name,
                nativeCurrency: chain.nativeCurrency,
                rpcUrls: [rpcUrl],
                blockExplorerUrls: [explorer]
              }
            ]
          })
        }
        await readState()
        if (walletChain !== chain.id) throw new Error('Select DogeOS Chikyū in your wallet.')
      }
      if (!account) throw new Error('Select a wallet account to continue.')
      clearStatus()
    } catch (error) {
      failure = error
    } finally {
      setBusy(false)
      updateAction()
    }
    if (failure) {
      if (reset || account !== beforeAccount || walletChain !== beforeChain) {
        if (!reset && account !== beforeAccount) resetViews()
        await syncViews()
      }
      showError(failure, true)
      return
    }
    if (!reset && account !== beforeAccount) resetViews()
    await syncViews()
  }

  async function reconcileAfterBusy(alreadyRefreshed) {
    if (!changedWhileBusy) return false
    changedWhileBusy = false
    if (!alreadyRefreshed) await syncViews()
    return true
  }

  return {
    account: () => account,
    chainId: () => walletChain,
    injected,
    readState,
    connect,
    handleProviderChange,
    reconcileAfterBusy
  }
}
