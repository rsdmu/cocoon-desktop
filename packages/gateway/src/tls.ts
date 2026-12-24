import { randomBytes, X509Certificate } from "node:crypto";
import { GatewayError, type TlsPort, type Vault } from "./ports.js";
import { createAuthority, createLeaf, fingerprintOf, isPrivateAddress, type KeyAndCertificate } from "./x509.js";

/**
 * The certificates of this computer. One authority, made here and constrained to localhost and
 * private networks, signs what the Word pane and the phones are shown. Keys live in the vault only.
 */

const DAY = 86_400_000;
const AUTHORITY_DAYS = 3650;
/** The longest browsers accept. */
const LEAF_DAYS = 397;
const RENEW_BEFORE = 30 * DAY;

interface StoredAuthority extends KeyAndCertificate {
  name: string;
}
interface StoredLeaf extends KeyAndCertificate {
  hosts: string[];
}

export function createTls(deps: { vault: Vault; now?: () => number }): TlsPort {
  const { vault } = deps;
  const now = deps.now ?? Date.now;

  /** A leaf must not outlive its authority, so the authority is renewed a whole leaf earlier. */
  function authority(): StoredAuthority {
    const kept = vault.read<StoredAuthority>("tls/authority");
    if (kept && lasts(kept, LEAF_DAYS * DAY)) return kept;
    // The mark tells two computers, or an old and a new one, apart in the system's list.
    const name = `Cocoon on this computer ${randomBytes(3).toString("hex").toUpperCase()}`;
    const made = { name, ...createAuthority({ commonName: name, days: AUTHORITY_DAYS, now: now() }) };
    vault.write("tls/authority", made);
    return made;
  }

  function lasts(pair: KeyAndCertificate, atLeast: number): boolean {
    try {
      const cert = new X509Certificate(pair.cert);
      return Date.parse(cert.validTo) - now() > atLeast && Date.parse(cert.validFrom) <= now();
    } catch {
      return false;
    }
  }

  function leaf(record: string, hosts: string[]): { pair: StoredLeaf; ca: StoredAuthority } {
    const ca = authority();
    const kept = vault.read<StoredLeaf>(record);
    const usable =
      kept !== null &&
      lasts(kept, RENEW_BEFORE) &&
      kept.hosts.length === hosts.length &&
      hosts.every((host) => kept.hosts.includes(host)) &&
      new X509Certificate(kept.cert).verify(new X509Certificate(ca.cert).publicKey);
    if (usable) return { pair: kept, ca };
    const made = createLeaf({ authority: ca, authorityName: ca.name, commonName: "Cocoon local server", hosts, days: LEAF_DAYS, now: now() });
    const pair = { hosts, ...made };
    vault.write(record, pair);
    return { pair, ca };
  }

  return {
    forLocalhost() {
      const { pair, ca } = leaf("tls/localhost", ["localhost", "127.0.0.1"]);
      return { key: pair.key, cert: pair.cert, ca: ca.cert, fingerprint: fingerprintOf(pair.cert) };
    },
    forNetwork(addresses) {
      const hosts = [...new Set(addresses)];
      if (hosts.length === 0 || !hosts.every(isPrivateAddress)) {
        throw new GatewayError("unsupported", {
          en: "Connect the phone to a private network, such as your Wi-Fi.",
          fr: "Connectez le téléphone à un réseau privé, comme votre Wi-Fi.",
        });
      }
      const { pair } = leaf("tls/network", hosts);
      return { key: pair.key, cert: pair.cert, fingerprint: fingerprintOf(pair.cert) };
    },
  };
}
