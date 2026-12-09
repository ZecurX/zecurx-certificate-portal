import { createHash } from "node:crypto";
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  keccak256,
  toUtf8Bytes,
} from "ethers";
import type { CertificateRecord } from "./_certificate.js";

const SEPOLIA_CHAIN_ID = 11155111n;
const ABI = [
  "function issueCertificate(bytes32 certificateIdHash, bytes32 certificateHash)",
  "function revokeCertificate(bytes32 certificateIdHash)",
  "function getCertificate(bytes32 certificateIdHash) view returns (bytes32 certificateHash, uint64 issuedAt, address issuer, bool exists, bool revoked)",
];

export type BlockchainReceipt = {
  network: "sepolia";
  chainId: number;
  contractAddress: string;
  transactionHash: string;
  blockNumber: number;
  certificateIdHash: string;
  certificateHash: string;
};

function configuration() {
  const rpcUrl = process.env.ETHEREUM_RPC_URL?.trim();
  const contractAddress = process.env.ETHEREUM_CERTIFICATE_CONTRACT?.trim();
  const privateKey = process.env.ETHEREUM_ISSUER_PRIVATE_KEY?.trim();
  if (!rpcUrl || !contractAddress || !privateKey) {
    throw new Error("Ethereum is not configured. Set ETHEREUM_RPC_URL, ETHEREUM_CERTIFICATE_CONTRACT, and ETHEREUM_ISSUER_PRIVATE_KEY.");
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(contractAddress)) {
    throw new Error("ETHEREUM_CERTIFICATE_CONTRACT must be a valid contract address.");
  }
  return { rpcUrl, contractAddress, privateKey };
}

function providerFor(rpcUrl: string) {
  return new JsonRpcProvider(rpcUrl, Number(SEPOLIA_CHAIN_ID), { staticNetwork: true });
}

async function assertSepolia(provider: JsonRpcProvider) {
  const network = await provider.getNetwork();
  if (network.chainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(`Configured Ethereum RPC is on chain ${network.chainId}; expected Sepolia (${SEPOLIA_CHAIN_ID}).`);
  }
}

export function certificateHashes(record: CertificateRecord) {
  const certificateIdHash = keccak256(toUtf8Bytes(record.certificateId));
  const originalFileHash = record.originalCertificate?.base64
    ? createHash("sha256").update(Buffer.from(record.originalCertificate.base64, "base64")).digest("hex")
    : null;

  // Canonical immutable fields only. Email, payment IDs and document bytes are never written on-chain.
  const canonical = JSON.stringify({
    certificateId: record.certificateId,
    courseCode: record.courseCode,
    name: record.name.trim().replace(/\s+/g, " "),
    issuedAt: record.issuedAt,
    issuedBy: record.issuedBy ?? "ZecurX Certifications Academy",
    expiresAt: record.expiresAt ?? null,
    skills: [...(record.skills ?? [])],
    originalFileSha256: originalFileHash,
  });
  const certificateHash = `0x${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
  return { certificateIdHash, certificateHash };
}

export async function issueOnEthereum(record: CertificateRecord): Promise<BlockchainReceipt> {
  const config = configuration();
  const provider = providerFor(config.rpcUrl);
  await assertSepolia(provider);
  const wallet = new Wallet(config.privateKey, provider);
  const contract = new Contract(config.contractAddress, ABI, wallet);
  const hashes = certificateHashes(record);
  const tx = await contract.issueCertificate(hashes.certificateIdHash, hashes.certificateHash);
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new Error("Ethereum certificate issuance transaction was not confirmed.");
  return {
    network: "sepolia",
    chainId: Number(SEPOLIA_CHAIN_ID),
    contractAddress: config.contractAddress,
    transactionHash: tx.hash,
    blockNumber: receipt.blockNumber,
    ...hashes,
  };
}

export async function revokeOnEthereum(certificateId: string) {
  const config = configuration();
  const provider = providerFor(config.rpcUrl);
  await assertSepolia(provider);
  const wallet = new Wallet(config.privateKey, provider);
  const contract = new Contract(config.contractAddress, ABI, wallet);
  const certificateIdHash = keccak256(toUtf8Bytes(certificateId));
  const tx = await contract.revokeCertificate(certificateIdHash);
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new Error("Ethereum revocation transaction was not confirmed.");
  return { transactionHash: tx.hash, blockNumber: receipt.blockNumber, certificateIdHash };
}

export async function verifyOnEthereum(record: CertificateRecord) {
  const config = configuration();
  const provider = providerFor(config.rpcUrl);
  await assertSepolia(provider);
  const contract = new Contract(config.contractAddress, ABI, provider);
  const hashes = certificateHashes(record);
  const chainRecord: any = await contract.getCertificate(hashes.certificateIdHash);
  const exists = Boolean(chainRecord.exists ?? chainRecord[3]);
  if (!exists) {
    return { verified: false, registered: false, revoked: false, reason: "Certificate ID is not registered on Ethereum." };
  }
  const onChainHash = String(chainRecord.certificateHash ?? chainRecord[0]).toLowerCase();
  const hashMatches = onChainHash === hashes.certificateHash.toLowerCase();
  const revoked = Boolean(chainRecord.revoked ?? chainRecord[4]);
  return {
    verified: hashMatches && !revoked,
    registered: true,
    revoked,
    hashMatches,
    certificateIdHash: hashes.certificateIdHash,
    certificateHash: onChainHash,
    issuedAt: Number(chainRecord.issuedAt ?? chainRecord[1]),
    issuer: String(chainRecord.issuer ?? chainRecord[2]),
    contractAddress: config.contractAddress,
    chainId: Number(SEPOLIA_CHAIN_ID),
    explorerUrl: `https://sepolia.etherscan.io/address/${config.contractAddress}`,
    reason: revoked ? "Certificate has been revoked on Ethereum." : hashMatches ? undefined : "Certificate data does not match its on-chain fingerprint.",
  };
}
