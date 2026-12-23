export function makeWav(seconds = 60): Buffer {
  const rate = 16000;
  const samples = seconds * rate;
  const size = samples * 2;
  const buffer = Buffer.alloc(44 + size);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + size, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(size, 40);
  for (let i = 0; i < samples; i++) {
    buffer.writeInt16LE(Math.round(1000 * Math.sin((i * 440 * 2 * Math.PI) / rate)), 44 + i * 2);
  }
  return buffer;
}
