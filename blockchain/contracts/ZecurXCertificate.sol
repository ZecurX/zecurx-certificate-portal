// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * ZecurX certificate registry.
 * Only addresses with ISSUER_ROLE (initially the deploying admin wallet) can
 * issue or revoke credentials. No learner PII or document bytes are stored.
 */
contract ZecurXCertificate is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    struct Certificate {
        bytes32 certificateHash;
        uint64 issuedAt;
        address issuer;
        bool exists;
        bool revoked;
    }

    mapping(bytes32 => Certificate) private certificates;

    event CertificateIssued(
        bytes32 indexed certificateIdHash,
        bytes32 indexed certificateHash,
        address indexed issuer,
        uint64 issuedAt
    );
    event CertificateRevoked(
        bytes32 indexed certificateIdHash,
        address indexed issuer,
        uint64 revokedAt
    );

    constructor(address admin) {
        require(admin != address(0), "Invalid admin");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
    }

    function issueCertificate(bytes32 certificateIdHash, bytes32 certificateHash)
        external
        onlyRole(ISSUER_ROLE)
    {
        require(certificateIdHash != bytes32(0), "Invalid certificate ID hash");
        require(certificateHash != bytes32(0), "Invalid certificate hash");
        require(!certificates[certificateIdHash].exists, "Certificate already exists");

        uint64 timestamp = uint64(block.timestamp);
        certificates[certificateIdHash] = Certificate({
            certificateHash: certificateHash,
            issuedAt: timestamp,
            issuer: msg.sender,
            exists: true,
            revoked: false
        });

        emit CertificateIssued(certificateIdHash, certificateHash, msg.sender, timestamp);
    }

    function revokeCertificate(bytes32 certificateIdHash) external onlyRole(ISSUER_ROLE) {
        Certificate storage certificate = certificates[certificateIdHash];
        require(certificate.exists, "Certificate does not exist");
        require(!certificate.revoked, "Certificate already revoked");

        certificate.revoked = true;
        emit CertificateRevoked(certificateIdHash, msg.sender, uint64(block.timestamp));
    }

    function getCertificate(bytes32 certificateIdHash)
        external
        view
        returns (
            bytes32 certificateHash,
            uint64 issuedAt,
            address issuer,
            bool exists,
            bool revoked
        )
    {
        Certificate storage certificate = certificates[certificateIdHash];
        return (
            certificate.certificateHash,
            certificate.issuedAt,
            certificate.issuer,
            certificate.exists,
            certificate.revoked
        );
    }
}
