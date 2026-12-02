/** Iterative radix-2 complex FFT, in place. Twiddles and bit reversal are cached per size. */

type Plan = { readonly cos: Float64Array; readonly sin: Float64Array; readonly rev: Uint32Array };
const plans = new Map<number, Plan>();

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

function plan(size: number): Plan {
  const cached = plans.get(size);
  if (cached) return cached;
  const half = size / 2;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  const bits = Math.log2(size);
  const rev = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const created = { cos, sin, rev };
  plans.set(size, created);
  return created;
}

export function fft(re: Float64Array, im: Float64Array): void {
  const size = re.length;
  if (!isPowerOfTwo(size) || im.length !== size) throw new RangeError(`FFT size must be a power of two, got ${size}`);
  const { cos, sin, rev } = plan(size);
  for (let i = 0; i < size; i++) {
    const j = rev[i] as number;
    if (j > i) {
      const tr = re[i] as number;
      re[i] = re[j] as number;
      re[j] = tr;
      const ti = im[i] as number;
      im[i] = im[j] as number;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= size; len *= 2) {
    const halfLen = len / 2;
    const step = size / len;
    for (let start = 0; start < size; start += len) {
      for (let k = 0; k < halfLen; k++) {
        const wr = cos[k * step] as number;
        const wi = sin[k * step] as number;
        const a = start + k;
        const b = a + halfLen;
        const br = re[b] as number;
        const bi = im[b] as number;
        const xr = br * wr - bi * wi;
        const xi = br * wi + bi * wr;
        re[b] = (re[a] as number) - xr;
        im[b] = (im[a] as number) - xi;
        re[a] = (re[a] as number) + xr;
        im[a] = (im[a] as number) + xi;
      }
    }
  }
}
