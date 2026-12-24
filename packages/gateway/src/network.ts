import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { isPrivateAddress } from "./x509.js";

/** Finds the address of this computer that a phone on the same Wi-Fi can reach. */

type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

interface LanCandidate {
  address: string;
  interfaceName: string;
  /** A VPN, a virtual machine or a container: a phone cannot reach it. */
  virtual: boolean;
}

const VIRTUAL =
  /^(utun|tun|tap|ppp|ipsec|wg|zt|tailscale|docker|br-|bridge|veth|virbr|vmnet|vboxnet|vnic|awdl|llw|anpi|feth|lxc|lxd|cni|flannel|podman)|vethernet|virtualbox|vmware|hyper-v|wsl|vpn|nordlynx|wireguard|zerotier|loopback|tap-windows/i;
const WIRELESS = /^(wl|wi-?fi|airport)/i;
const PHYSICAL = /^(en|eth|em|ethernet)/i;

function rank(candidate: LanCandidate): number {
  const { address, interfaceName, virtual } = candidate;
  const link = interfaceName === "en0" || WIRELESS.test(interfaceName) ? 0 : PHYSICAL.test(interfaceName) ? 1 : 2;
  // Homes and small offices use 192.168; 172.16-31 is most often a container network.
  const range = address.startsWith("192.168.") ? 0 : address.startsWith("10.") ? 1 : 2;
  return (virtual ? 100 : 0) + link * 10 + range;
}

/** Private IPv4 addresses, the most likely first. */
function lanCandidates(interfaces: Interfaces = networkInterfaces()): LanCandidate[] {
  const found: LanCandidate[] = [];
  for (const [interfaceName, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4") continue;
      if (!isPrivateAddress(entry.address) || entry.address.startsWith("127.")) continue;
      // One address alone on its network is a tunnel, whatever its name.
      const virtual = VIRTUAL.test(interfaceName) || entry.netmask === "255.255.255.255";
      found.push({ address: entry.address, interfaceName, virtual });
    }
  }
  return found.sort((a, b) => rank(a) - rank(b));
}

/** Null when there is no network a phone could share: opening a VPN's address would help nobody. */
export function pickLanAddress(interfaces?: Interfaces): string | null {
  return lanCandidates(interfaces).find((candidate) => !candidate.virtual)?.address ?? null;
}

export const hasAddress = (address: string, interfaces?: Interfaces): boolean =>
  lanCandidates(interfaces).some((candidate) => candidate.address === address);
