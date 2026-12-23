import { generateKeyPairSync, sign } from 'node:crypto'

/** Makes a certificate that nobody else vouches for, such as the one of League of Legends. */
export function makeCertificate(): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  // This spells out the parts of an X.509 certificate, because Node.js can't make one.
  const algorithm = sequence(der(0x06, [42, 134, 72, 134, 247, 13, 1, 1, 11]), der(0x05, []))
  const commonName = sequence(der(0x06, [85, 4, 3]), der(0x0c, Buffer.from('rclient')))
  const name = sequence(der(0x31, commonName))
  const date = (text: string) => der(0x17, Buffer.from(text))
  const validity = sequence(date('250101000000Z'), date('491231235959Z'))
  const spki = publicKey.export({ type: 'spki', format: 'der' })
  const content = sequence(der(0x02, [1]), algorithm, name, validity, name, spki)
  const signature = der(0x03, [0, ...sign('sha256', content, privateKey)])
  const certificate = sequence(content, algorithm, signature).toString('base64')
  return {
    key: `${privateKey.export({ type: 'pkcs8', format: 'pem' })}`,
    cert: `-----BEGIN CERTIFICATE-----\n${certificate}\n-----END CERTIFICATE-----\n`,
  }
}

const sequence = (...parts: Buffer[]) => der(0x30, Buffer.concat(parts))

/** One value in the format of certificates: its type, its length, and then the value itself. */
function der(type: number, value: ArrayLike<number>): Buffer {
  const { length } = value
  const bytes = length < 128 ? [] : length < 256 ? [length] : [length >> 8, length & 255]
  const size = bytes.length > 0 ? [128 + bytes.length, ...bytes] : [length]
  return Buffer.from([type, ...size, ...Array.from(value)])
}
