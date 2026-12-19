// Generates resources/icon.png (512x512 gradient rounded square with a "send" mark), no dependencies.
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const S = 512
const R = 112
const px = Buffer.alloc(S * S * 4)
const crcT = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc = (b) => {
  let c = -1
  for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
const chunk = (t, d) => {
  const l = Buffer.alloc(4)
  l.writeUInt32BE(d.length)
  const td = Buffer.concat([Buffer.from(t), d])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([l, td, c])
}
const side = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])
const inTri = (x, y, a, b, c) => {
  const p = [x, y]
  const d1 = side(p, a, b), d2 = side(p, b, c), d3 = side(p, c, a)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const cx = Math.min(Math.max(x, R), S - R)
    const cy = Math.min(Math.max(y, R), S - R)
    if (Math.hypot(x - cx, y - cy) > R) continue
    const t = (x + y) / (2 * S)
    let r = 37, g = 99, b = 235
    if (inTri(x, y, [130, 270], [390, 130], [300, 390]) && !inTri(x, y, [215, 280], [330, 190], [290, 330])) r = g = b = 255
    const i = (y * S + x) * 4
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255
  }
}
const stride = S * 4 + 1
const raw = Buffer.alloc(stride * S)
for (let y = 0; y < S; y++) px.copy(raw, y * stride + 1, y * S * 4, (y + 1) * S * 4)
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6
mkdirSync('resources', { recursive: true })
writeFileSync('resources/icon.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
console.log('resources/icon.png written')
