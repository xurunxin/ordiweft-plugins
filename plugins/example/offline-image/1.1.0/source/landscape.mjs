// SPDX-License-Identifier: Apache-2.0
// A dependency-free RGB PNG. Only bounded, host-validated dimensions enter here.
import {crc32, deflateSync} from 'node:zlib'
import {createHash} from 'node:crypto'

function uint32(value) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value)
  return bytes
}

function chunk(type, data) {
  const payload = Buffer.concat([Buffer.from(type), data])
  return Buffer.concat([uint32(data.length), payload, uint32(crc32(payload))])
}

const palettes = [
  [[21, 22, 68], [178, 108, 180], [255, 185, 123], [32, 20, 67]],
  [[16, 44, 74], [78, 179, 179], [255, 218, 147], [8, 50, 69]],
  [[60, 38, 99], [246, 135, 126], [255, 214, 163], [56, 23, 75]],
  [[12, 41, 75], [108, 148, 223], [239, 184, 216], [17, 31, 75]]
]

export function landscape(width, height, seed, index) {
  const entropy = createHash('sha256').update(seed).update(uint32(index)).digest()
  const [zenith, haze, horizon, ground] = palettes[entropy[0] % palettes.length]
  const sunX = .25 + .50 * entropy[1] / 255
  const sunY = .33 + .1 * entropy[2] / 255
  const radius = Math.min(width, height) * (.10 + entropy[3] / 4096)
  const stride = 1 + width * 3
  const pixels = Buffer.alloc(height * stride)
  const ridges = new Float64Array(5)
  for (let x = 0; x < width; x++) {
    const u = x / width
    const dx = (u - sunX) * width
    for (let j = 0; j < ridges.length; j++) {
      const phase = entropy[4 + j] * .05
      ridges[j] = .50 + j * .088 + .08 * Math.sin((5 + j) * u + phase)
        + .024 * Math.sin(23 * u - phase) + .008 * Math.sin(49 * u + phase)
    }
    for (let y = 0; y < height; y++) {
      const v = y / height
      const offset = y * stride + 1 + x * 3
      const distance = Math.hypot(dx, (v - sunY) * height) / radius
      const glow = distance < 1 ? 1 : .35 * Math.exp(1 - distance)
      const band = Math.min(1, v / .64)
      let layer = ridges.length - 1
      while (layer >= 0 && v < ridges[layer]) layer--
      for (let i = 0; i < 3; i++) {
        const sky = band < .5 ? zenith[i] + (haze[i] - zenith[i]) * band * 2
          : haze[i] + (horizon[i] - haze[i]) * (band * 2 - 1)
        const depth = layer < 0 ? 0 : .3 + .14 * layer + .11 * (v - ridges[layer])
        pixels[offset + i] = layer < 0 ? sky + ([255, 249, 206][i] - sky) * glow
          : horizon[i] * (1 - depth) + ground[i] * depth
      }
    }
  }
  const header = Buffer.concat([uint32(width), uint32(height), Buffer.from([8, 2, 0, 0, 0])])
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}
