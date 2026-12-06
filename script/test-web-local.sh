#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Start a fresh private Anvil, seed both markets and exercise the built website.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(mktemp -d)"
node_pid=''
finish() {
  if [[ -n "$node_pid" ]]; then kill "$node_pid" 2>/dev/null || true; fi
  if [[ -d "$scratch" ]]; then rm -rf -- "$scratch"; fi
}
trap finish EXIT
cd "$root"
port="$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
rpc="http://127.0.0.1:$port"
anvil --host 127.0.0.1 --port "$port" --chain-id 6281971 --silent > "$scratch/anvil.log" 2>&1 &
node_pid=$!
for i in {1..80}; do
  kill -0 "$node_pid" || { cat "$scratch/anvil.log"; exit 1; }
  if cast chain-id --rpc-url "$rpc" >/dev/null 2>&1; then break; fi
  sleep .2
done
[[ "$(cast chain-id --rpc-url "$rpc")" == 6281971 ]]
[[ "$(cast rpc web3_clientVersion --rpc-url "$rpc")" == *anvil* ]]
export PUPPY_DEPLOYER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
export PUPPY_ADMIN="$PUPPY_DEPLOYER"
export PUPPY_SEED_DEMO=true
wrapped=0x5300000000000000000000000000000000000004
runtime="$(forge inspect MockWETH deployedBytecode)"
cast rpc anvil_setCode "$wrapped" "$runtime" --rpc-url "$rpc" >/dev/null
# Solidity encodes short strings inline, with twice their length in the last byte.
short_string() { node -e 'const b=Buffer.from(process.argv[1]);console.log("0x"+b.toString("hex").padEnd(62,"0")+(2*b.length).toString(16).padStart(2,"0"))' "$1"; }
cast rpc anvil_setStorageAt "$wrapped" 0x0 "$(short_string 'Wrapped DOGE')" --rpc-url "$rpc" >/dev/null
cast rpc anvil_setStorageAt "$wrapped" 0x1 "$(short_string 'WDOGE')" --rpc-url "$rpc" >/dev/null
cast rpc anvil_setStorageAt "$wrapped" 0x2 "$(cast to-uint256 18)" --rpc-url "$rpc" >/dev/null
cast rpc evm_mine --rpc-url "$rpc" >/dev/null
mkdir -p "$scratch/.local" "$scratch/script"
cp -R src treasury foundry.toml "$scratch/"
cp script/DeployPuppySwap.s.sol script/DeployPuppyTreasury.s.sol "$scratch/script/"
ln -s "$root/vendor" "$scratch/vendor"
(
  cd "$scratch"
  forge script script/DeployPuppySwap.s.sol:DeployPuppySwap --rpc-url "$rpc" \
    --unlocked --sender "$PUPPY_DEPLOYER" --broadcast --non-interactive --slow
) > "$scratch/deployment.log" || { tail -45 "$scratch/deployment.log"; exit 1; }
addresses="$scratch/.local/deployment-addresses.json"
node script/generate-deployment.mjs --rpc-url "$rpc" --addresses "$addresses" --check-only \
  --broadcast "$scratch/broadcast/DeployPuppySwap.s.sol/6281971/run-latest.json"
# Both council members below belong only to this disposable Anvil chain.
export PUPPY_LEGACY_ROUTER="$(node -p 'require(process.argv[1]).router' "$addresses")"
export PUPPY_OWNER_TWO=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
export PUPPY_OWNER_THREE=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
(
  cd "$scratch"
  forge script script/DeployPuppyTreasury.s.sol:DeployPuppyTreasury --rpc-url "$rpc" \
    --unlocked --sender "$PUPPY_DEPLOYER" --broadcast --non-interactive --slow
) > "$scratch/treasury.log" || { tail -45 "$scratch/treasury.log"; exit 1; }
node script/treasury-release.mjs --rpc-url "$rpc" --check-only --preview-out "$scratch/treasury-preview.json" \
  --addresses "$scratch/.local/treasury-addresses.json" --broadcast "$scratch/broadcast/DeployPuppyTreasury.s.sol/6281971/run-latest.json"
npm --prefix app run build
PUPPY_QA_RPC="$rpc" node script/smoke-web.mjs "$addresses" "$scratch/treasury-preview.json"
