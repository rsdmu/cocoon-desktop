import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject, createPrivateKey, createPublicKey } from "node:crypto";
import { isIPv4 } from "node:net";

/**
 * Just enough DER to write two kinds of certificate: the authority of this computer, and the
 * short-lived one that a local server shows. Node reads certificates but cannot make them.
 */

const DAY = 86_400_000;

/* ───────── DER ───────── */

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  if (body.length < 0x80) return Buffer.concat([Buffer.from([tag, body.length]), body]);
  const size: number[] = [];
  for (let left = body.length; left > 0; left = Math.floor(left / 256)) size.unshift(left % 256);
  return Buffer.concat([Buffer.from([tag, 0x80 | size.length, ...size]), body]);
}

const sequence = (...parts: Buffer[]): Buffer => der(0x30, ...parts);
const set = (...parts: Buffer[]): Buffer => der(0x31, ...parts);
const octets = (body: Buffer): Buffer => der(0x04, body);
const explicit = (n: number, body: Buffer): Buffer => der(0xa0 | n, body);
const utf8 = (text: string): Buffer => der(0x0c, Buffer.from(text, "utf8"));
const TRUE = der(0x01, Buffer.from([0xff]));

/** A positive integer, in the shortest form: no useless leading zero, never a negative sign bit. */
function integer(bytes: Buffer): Buffer {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  const short = bytes.subarray(start);
  return der(0x02, short[0] & 0x80 ? Buffer.concat([Buffer.from([0]), short]) : short);
}

function oid(dotted: string): Buffer {
  const [first, second, ...rest] = dotted.split(".").map(Number);
  const out: number[] = [first * 40 + second];
  for (const part of rest) {
    const digits = [part & 0x7f];
    for (let left = part >>> 7; left > 0; left >>>= 7) digits.unshift(0x80 | (left & 0x7f));
    out.push(...digits);
  }
  return der(0x06, Buffer.from(out));
}

/** Named bits, first bit first. DER wants the trailing zeros cut. */
function namedBits(...positions: number[]): Buffer {
  const last = Math.max(...positions);
  const bytes = Buffer.alloc(Math.floor(last / 8) + 1);
  for (const at of positions) bytes[Math.floor(at / 8)] |= 0x80 >> at % 8;
  return der(0x03, Buffer.from([7 - (last % 8)]), bytes);
}

/** RFC 5280: two-digit years until 2049, four digits after. */
function time(at: Date): Buffer {
  const text = at.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z";
  return at.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(text.slice(2))) : der(0x18, Buffer.from(text));
}

/* ───────── Certificates ───────── */

const ECDSA_SHA256 = sequence(oid("1.2.840.10045.4.3.2"));
const SERVER_AUTH = sequence(oid("1.3.6.1.5.5.7.3.1"));

const name = (commonName: string): Buffer =>
  sequence(set(sequence(oid("2.5.4.10"), utf8("Cocoon"))), set(sequence(oid("2.5.4.3"), utf8(commonName))));

const extension = (id: string, critical: boolean, value: Buffer): Buffer =>
  critical ? sequence(oid(id), TRUE, octets(value)) : sequence(oid(id), octets(value));

const ipBytes = (address: string): Buffer => Buffer.from(address.split(".").map(Number));
const dnsName = (host: string): Buffer => der(0x82, Buffer.from(host, "ascii"));
const ipName = (bytes: Buffer): Buffer => der(0x87, bytes);

/** What the authority may ever vouch for: this computer and private networks, never a site. */
const PRIVATE_RANGES: ReadonlyArray<readonly [network: string, mask: string]> = [
  ["127.0.0.0", "255.0.0.0"],
  ["10.0.0.0", "255.0.0.0"],
  ["172.16.0.0", "255.240.0.0"],
  ["192.168.0.0", "255.255.0.0"],
];

export function isPrivateAddress(address: string): boolean {
  if (!isIPv4(address)) return false;
  const bytes = ipBytes(address);
  return PRIVATE_RANGES.some(([network, mask]) => {
    const [net, bits] = [ipBytes(network), ipBytes(mask)];
    return bytes.every((byte, i) => (byte & bits[i]) === net[i]);
  });
}

function nameConstraints(): Buffer {
  const permitted = [
    sequence(dnsName("localhost")),
    ...PRIVATE_RANGES.map(([network, mask]) => sequence(ipName(Buffer.concat([ipBytes(network), ipBytes(mask)])))),
  ];
  return sequence(der(0xa0, ...permitted));
}

const publicInfo = (key: KeyObject): Buffer =>
  createPublicKey(key.export({ type: "pkcs8", format: "pem" })).export({ type: "spki", format: "der" });

/** The usual key id: SHA-1 of the point itself, the last 65 bytes of a P-256 public key. An id, not a proof. */
const keyId = (spki: Buffer): Buffer => createHash("sha1").update(spki.subarray(-65)).digest();

const pem = (body: Buffer): string =>
  `-----BEGIN CERTIFICATE-----\n${body.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;

export interface KeyAndCertificate {
  /** PKCS#8 PEM. */
  key: string;
  cert: string;
}

interface Request {
  subject: Buffer;
  issuer: Buffer;
  from: Date;
  days: number;
  publicKey: Buffer;
  signer: KeyObject;
  extensions: Buffer[];
}

function certificate(input: Request): string {
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const body = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    ECDSA_SHA256,
    input.issuer,
    sequence(time(input.from), time(new Date(input.from.getTime() + input.days * DAY))),
    input.subject,
    input.publicKey,
    explicit(3, sequence(...input.extensions)),
  );
  const signature = sign("sha256", body, input.signer);
  return pem(sequence(body, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature)));
}

const newKey = (): KeyObject => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
const keyPem = (key: KeyObject): string => key.export({ type: "pkcs8", format: "pem" }).toString();
/** A clock a little behind on the phone must not refuse a certificate made a minute ago. */
const start = (now: number): Date => new Date(now - DAY);

export function createAuthority(input: { commonName: string; days: number; now: number }): KeyAndCertificate {
  const key = newKey();
  const publicKey = publicInfo(key);
  const subject = name(input.commonName);
  const cert = certificate({
    subject,
    issuer: subject,
    from: start(input.now),
    days: input.days,
    publicKey,
    signer: key,
    extensions: [
      extension("2.5.29.19", true, sequence(TRUE, integer(Buffer.from([0])))),
      extension("2.5.29.15", true, namedBits(5, 6)),
      extension("2.5.29.37", false, SERVER_AUTH),
      extension("2.5.29.30", true, nameConstraints()),
      extension("2.5.29.14", false, octets(keyId(publicKey))),
    ],
  });
  return { key: keyPem(key), cert };
}

export function createLeaf(input: {
  authority: KeyAndCertificate;
  authorityName: string;
  commonName: string;
  hosts: string[];
  days: number;
  now: number;
}): KeyAndCertificate {
  const key = newKey();
  const publicKey = publicInfo(key);
  const signer = createPrivateKey(input.authority.key);
  const names = input.hosts.map((host) => (isIPv4(host) ? ipName(ipBytes(host)) : dnsName(host)));
  const cert = certificate({
    subject: name(input.commonName),
    issuer: name(input.authorityName),
    from: start(input.now),
    days: input.days,
    publicKey,
    signer,
    extensions: [
      extension("2.5.29.19", true, sequence()),
      extension("2.5.29.15", true, namedBits(0)),
      extension("2.5.29.37", false, SERVER_AUTH),
      extension("2.5.29.17", false, sequence(...names)),
      extension("2.5.29.14", false, octets(keyId(publicKey))),
      extension("2.5.29.35", false, sequence(der(0x80, keyId(publicInfo(signer))))),
    ],
  });
  return { key: keyPem(key), cert };
}

/** « AB:CD… », as browsers show it. */
export const fingerprintOf = (cert: string): string => new X509Certificate(cert).fingerprint256;
