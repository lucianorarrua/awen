/** How loud speech sounds, as ITU-R BS.1770 measures it for one channel, in LUFS. -Infinity when there is nothing to hear. */
export function loudness(samples: Int16Array, sampleRate: number): number {
  const weighted = highPass(highShelf(Float64Array.from(samples, (sample) => sample / 32768), sampleRate), sampleRate);
  // Blocks of 400 ms that overlap by three quarters. Something shorter is one block.
  const size = Math.min(Math.round(0.4 * sampleRate), weighted.length);
  const step = Math.max(Math.round(0.1 * sampleRate), 1);
  const powers: number[] = [];
  for (let start = 0; size > 0 && start + size <= weighted.length; start += step) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += weighted[i]! ** 2;
    powers.push(sum / size);
  }
  // Silences are left out: first what is silent for anyone, then what is much quieter than the rest.
  const audible = powers.filter((power) => toLufs(power) > -70);
  const threshold = toLufs(mean(audible)) - 10;
  return toLufs(mean(audible.filter((power) => toLufs(power) > threshold)));
}

const toLufs = (power: number): number => -0.691 + 10 * Math.log10(power);
const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

/** The two filters of the K weighting, with the coefficients worked out for any rate. */
function highShelf(input: Float64Array, sampleRate: number): Float64Array {
  const [frequency, gain, q] = [1681.974450955533, 3.999843853973347, 0.7071752369554196];
  const k = Math.tan((Math.PI * frequency) / sampleRate);
  const high = 10 ** (gain / 20);
  const middle = high ** 0.4996667741545416;
  const a0 = 1 + k / q + k * k;
  return biquad(input, [(high + (middle * k) / q + k * k) / a0, (2 * (k * k - high)) / a0, (high - (middle * k) / q + k * k) / a0], [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]);
}

function highPass(input: Float64Array, sampleRate: number): Float64Array {
  const [frequency, q] = [38.13547087602444, 0.5003270373238773];
  const k = Math.tan((Math.PI * frequency) / sampleRate);
  const a0 = 1 + k / q + k * k;
  return biquad(input, [1, -2, 1], [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]);
}

function biquad(input: Float64Array, [b0, b1, b2]: number[], [a1, a2]: number[]): Float64Array {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return input.map((x) => {
    const y = b0! * x + b1! * x1 + b2! * x2 - a1! * y1 - a2! * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  });
}
