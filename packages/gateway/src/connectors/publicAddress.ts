import { BlockList, isIP } from "node:net";

/** Which numeric addresses belong to the public internet. Anything unclear is refused. */

const closedV4 = new BlockList();
for (const range of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
  "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
  "224.0.0.0/4", "240.0.0.0/4",
  // Public in form, but the inner service of a cloud.
  "168.63.129.16/32",
]) {
  const [net, bits] = range.split("/");
  closedV4.addSubnet(net, Number(bits), "ipv4");
}

/** Only 2000::/3 is public. This leaves out loopback, local, multicast, IPv4-mapped and NAT64. */
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
/** Inside it: Teredo and other special uses, documentation, and 6to4, which hides an IPv4. */
const closedV6 = new BlockList();
closedV6.addSubnet("2001::", 23, "ipv6");
closedV6.addSubnet("2001:db8::", 32, "ipv6");
closedV6.addSubnet("2002::", 16, "ipv6");
closedV6.addSubnet("3fff::", 20, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !closedV4.check(address, "ipv4");
  if (family !== 6 || address.includes("%")) return false;
  return publicV6.check(address, "ipv6") && !closedV6.check(address, "ipv6");
}
