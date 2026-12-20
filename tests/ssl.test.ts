import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { X509Certificate } from 'node:crypto'
import { it, expect } from 'vitest'
import { prepareCertificate } from '../scripts/dev-ssl'

it('renews a broken or out-of-subnet development certificate only when needed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rift-quarry-ssl-'))
  const file = join(dir, '_cert.pem')
  try {
    writeFileSync(file, 'incomplete')
    expect(await prepareCertificate(dir, ['192.168.10.11'])).toBe(true)
    const a = new X509Certificate(readFileSync(file))
    expect(a.checkIP('192.168.10.11')).toBeTruthy()
    expect(await prepareCertificate(dir, ['192.168.10.11'])).toBe(false)
    expect(await prepareCertificate(dir, ['10.1.1.3', '192.168.10.110'])).toBe(true)
    const b = new X509Certificate(readFileSync(file))
    expect(b.checkIP('192.168.10.11')).toBeUndefined()
    expect(b.checkIP('192.168.10.110')).toBeTruthy()
    expect(b.checkIP('10.1.1.3')).toBeTruthy()
    expect(b.checkHost('localhost')).toBeTruthy()
    expect(b.verify(b.publicKey)).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
