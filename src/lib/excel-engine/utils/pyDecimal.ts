// Python decimal.Decimal subset (default context: prec 28, ROUND_HALF_EVEN) for the
// str() lengths the Python engine measures column widths with.

const TEN = BigInt(10);
const ZERO = BigInt(0);
const ONE = BigInt(1);
const FIVE = BigInt(5);
const TWO = BigInt(2);

function pow10(n: number): bigint {
  let r = ONE;
  for (let i = 0; i < n; i++) r *= TEN;
  return r;
}

function digits(c: bigint): number {
  return c.toString().length;
}

export class Dec {
  constructor(
    readonly neg: boolean,
    readonly coeff: bigint,
    readonly exp: number,
  ) {}

  /** Decimal(s); null where Python raises InvalidOperation. */
  static parse(text: string): Dec | null {
    const m = /^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text.trim());
    if (!m) return null;
    const intPart = m[2] ?? "";
    const frac = m[3] ?? "";
    if (intPart === "" && frac === "") return null;
    const coeff = BigInt((intPart + frac).replace(/^0+(?=\d)/, "") || "0");
    const exp = (m[4] ? parseInt(m[4], 10) : 0) - frac.length;
    return new Dec(m[1] === "-", coeff, exp);
  }

  isZero(): boolean {
    return this.coeff === ZERO;
  }

  gtZero(): boolean {
    return !this.neg && this.coeff > ZERO;
  }

  negate(): Dec {
    if (this.isZero()) return new Dec(false, this.coeff, this.exp);
    return new Dec(!this.neg, this.coeff, this.exp);
  }

  private signed(): bigint {
    return this.neg ? -this.coeff : this.coeff;
  }

  add(other: Dec): Dec {
    const exp = Math.min(this.exp, other.exp);
    if (this.isZero() && other.isZero()) return new Dec(this.neg && other.neg, ZERO, exp);
    const a = this.signed() * pow10(this.exp - exp);
    const b = other.signed() * pow10(other.exp - exp);
    const s = a + b;
    return fix(s < ZERO, s < ZERO ? -s : s, exp);
  }

  sub(other: Dec): Dec {
    return this.add(other.isZero() ? new Dec(!other.neg, other.coeff, other.exp) : other.negate());
  }

  div(other: Dec, prec = 28): Dec {
    if (other.isZero()) throw new Error("decimal division by zero");
    const neg = this.neg !== other.neg;
    if (this.isZero()) return fix(neg, ZERO, this.exp - other.exp, prec);
    const shift = digits(other.coeff) - digits(this.coeff) + prec + 1;
    let exp = this.exp - other.exp - shift;
    let coeff: bigint;
    let rem: bigint;
    if (shift >= 0) {
      const n = this.coeff * pow10(shift);
      coeff = n / other.coeff;
      rem = n % other.coeff;
    } else {
      const d = other.coeff * pow10(-shift);
      coeff = this.coeff / d;
      rem = this.coeff % d;
    }
    if (rem !== ZERO) {
      if (coeff % FIVE === ZERO) coeff += ONE;
    } else {
      const ideal = this.exp - other.exp;
      while (exp < ideal && coeff % TEN === ZERO) {
        coeff /= TEN;
        exp += 1;
      }
    }
    return fix(neg, coeff, exp, prec);
  }

  mul(other: Dec, prec = 28): Dec {
    return fix(this.neg !== other.neg, this.coeff * other.coeff, this.exp + other.exp, prec);
  }

  /** -1, 0 or 1, as Python compares Decimal values. */
  cmp(other: Dec): number {
    const exp = Math.min(this.exp, other.exp);
    const a = this.signed() * pow10(this.exp - exp);
    const b = other.signed() * pow10(other.exp - exp);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  /** int(self.quantize(Decimal('1'), rounding=ROUND_HALF_UP)). */
  quantizeHalfUpInt(): number {
    let q: bigint;
    if (this.exp >= 0) q = this.coeff * pow10(this.exp);
    else {
      const d = pow10(-this.exp);
      q = this.coeff / d;
      if ((this.coeff % d) * TWO >= d) q += ONE;
    }
    const n = Number(q);
    return this.neg && n !== 0 ? -n : n;
  }

  /** Python Decimal.__str__ (scientific notation off the plain range). */
  toString(): string {
    const intStr = this.coeff.toString();
    const leftdigits = this.exp + intStr.length;
    const dotplace = this.exp <= 0 && leftdigits > -6 ? leftdigits : 1;
    let intpart: string;
    let fracpart: string;
    if (dotplace <= 0) {
      intpart = "0";
      fracpart = "." + "0".repeat(-dotplace) + intStr;
    } else if (dotplace >= intStr.length) {
      intpart = intStr + "0".repeat(dotplace - intStr.length);
      fracpart = "";
    } else {
      intpart = intStr.slice(0, dotplace);
      fracpart = "." + intStr.slice(dotplace);
    }
    let expStr = "";
    if (leftdigits !== dotplace) {
      const e = leftdigits - dotplace;
      expStr = "E" + (e >= 0 ? "+" : "") + String(e);
    }
    return (this.neg ? "-" : "") + intpart + fracpart + expStr;
  }
}

/** Round a result to the context precision with ROUND_HALF_EVEN. */
function fix(neg: boolean, coeff: bigint, exp: number, prec = 28): Dec {
  const n = digits(coeff);
  if (n <= prec) return new Dec(neg, coeff, exp);
  const drop = n - prec;
  const div = pow10(drop);
  let q = coeff / div;
  const r = coeff % div;
  const half = div / TWO;
  if (r > half || (r === half && q % TWO === ONE)) q += ONE;
  exp += drop;
  if (digits(q) > prec) {
    q /= TEN;
    exp += 1;
  }
  return new Dec(neg, q, exp);
}
