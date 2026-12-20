import { X509Certificate, createPrivateKey, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { getCertificate } from '@vitejs/plugin-basic-ssl'

// basic-ssl 2.1 encodes every custom domain as dNSName, even a numeric
// address. Browsers checking an IP literal need an iPAddress SAN (type 7).
export async function prepareCertificate(dir: string, addresses: readonly string[]) {
  const path = join(dir, '_cert.pem')
  if (existsSync(path)) {
    const pem = readFileSync(path)
    try {
      const cert = new X509Certificate(pem)
      if (
        Date.parse(cert.validTo) > Date.now() &&
        cert.checkPrivateKey(createPrivateKey(pem)) &&
        cert.checkHost('localhost') &&
        addresses.every((ip) => cert.checkIP(ip))
      )
        return false
    } catch {
      /* An incomplete cache is also safe to replace. */
    }
    unlinkSync(path)
  }
  mkdirSync(dir, { recursive: true })
  // Give the plugin's asynchronous identity cache its own directory so its
  // delayed write cannot overwrite the final LAN certificate.
  const pem = await getCertificate(join(dir, 'identity'), 'Rift Quarry')
  const { default: forge } = await import('node-forge')
  const key = forge.pki.privateKeyFromPem(pem)
  const cert = forge.pki.certificateFromPem(pem.slice(pem.indexOf('-----BEGIN CERTIFICATE')))
  cert.serialNumber = '01' + randomBytes(15).toString('hex')
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
        { type: 7, ip: '::1' },
        ...addresses.map((ip) => ({ type: 7, ip })),
      ],
    },
  ])
  cert.sign(key, forge.md.sha256.create())
  const combined = forge.pki.privateKeyToPem(key) + forge.pki.certificateToPem(cert)
  writeFileSync(path, combined, { mode: 0o600 })
  return true
}
