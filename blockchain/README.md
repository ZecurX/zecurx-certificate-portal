# Ethereum certificate registry (Sepolia)

## What is recorded on-chain

The registry stores only:
- A Keccak-256 hash of the ZecurX certificate ID.
- A SHA-256 fingerprint of canonical certificate metadata (and the SHA-256 of the uploaded original file when present).
- Issuance time, issuer address, and revocation state.

Names, email addresses, payment IDs, PDF/image bytes, and revocation reasons remain off-chain in the existing certificate store.

## Authorization

The Solidity contract uses OpenZeppelin AccessControl. The constructor grants `DEFAULT_ADMIN_ROLE` and `ISSUER_ROLE` to the supplied admin wallet. The server signs issue/revoke transactions using `ETHEREUM_ISSUER_PRIVATE_KEY`; this private key must correspond to an address with `ISSUER_ROLE`.

The existing `ADMIN_API_KEY` check remains mandatory on the HTTP issuance and revocation routes. Never place either secret in browser code or a `VITE_*` variable.

## Deploy to Sepolia with Remix

1. Create a dedicated test wallet. Do not use a personal wallet holding valuable assets.
2. Add the Sepolia test network to the wallet and obtain Sepolia test ETH from a reputable faucet.
3. Open Remix at https://remix.ethereum.org and create `ZecurXCertificate.sol`.
4. Copy `blockchain/contracts/ZecurXCertificate.sol` into Remix. Ensure the OpenZeppelin Contracts dependency is available to the compiler.
5. Compile with Solidity 0.8.24 or a compatible 0.8.x compiler.
6. In Deploy & Run, select Injected Provider - MetaMask and confirm the network is Sepolia.
7. Deploy `ZecurXCertificate`. Pass the dedicated issuer wallet address as the constructor's `admin` argument. Deploy from that same wallet so it receives both roles.
8. Copy the deployed contract address. Confirm the deployment transaction on https://sepolia.etherscan.io.

## Server configuration

Set these as server-side environment variables in Vercel (Preview first, then Production only after testing):

- `ETHEREUM_RPC_URL`: your Sepolia RPC URL from Alchemy or Infura.
- `ETHEREUM_CERTIFICATE_CONTRACT`: deployed contract address.
- `ETHEREUM_ISSUER_PRIVATE_KEY`: dedicated Sepolia issuer wallet private key.
- Keep the existing `ADMIN_API_KEY`, Redis/Postgres storage, and other required environment variables.

Do not commit real values to GitHub. Redeploy after setting environment variables.

## API behavior

- `POST /api/admin-issue-certificate`: requires the existing `x-admin-key`; issues on Sepolia and waits for one confirmation before saving the certificate as issued.
- `POST /api/admin-revoke-certificate`: requires the same admin authentication; revokes on Sepolia before updating the off-chain record.
- `GET /api/verify-certificate?id=...&name=...`: validates the supplied name against the off-chain record, then checks the on-chain fingerprint and revocation flag.

A blockchain RPC or transaction failure returns an error; the API must not report successful issuance/revocation when chain confirmation failed. Public verification includes the transaction/contract/network details but no personal data.

## Before production

This implementation is Sepolia-only by design. Do not point it at Ethereum mainnet yet. First run issue, verify, revoke, and verify-again tests on Sepolia; inspect the contract and server code; set monitoring and transaction-failure alerts; and arrange an independent smart-contract security review. A production rollout needs a separately deployed and reviewed mainnet contract, mainnet RPC, dedicated production signer/key custody, and an explicit configuration change.

## Operational note

The blockchain transaction and Redis/Postgres write are separate systems and cannot be committed atomically. The API waits for a confirmed chain transaction before finalizing the database record. Monitor failed API requests and reconcile any transaction that succeeds while the subsequent storage write fails before retrying.
