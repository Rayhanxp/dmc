// Amount in English words, Bangladeshi grouping (crore / lakh / thousand / hundred), e.g.
// "3500.00" -> "Three thousand five hundred taka only"; "1250.50" -> "One thousand two hundred fifty taka and fifty paisa only".
// Works on the decimal string via BigInt paisa (src/lib/money.ts), never on a float.
import { toPaisa } from "../../src/lib/money.ts";

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
function words(n: bigint): string {
  if (n === 0n) return "zero";
  const parts: string[] = [];
  const crore = n / 10000000n; n %= 10000000n;
  if (crore > 0n) parts.push(`${words(crore)} crore`); // crore may itself exceed 99
  const lakh = Number(n / 100000n); n %= 100000n;
  if (lakh) parts.push(`${below100(lakh)} lakh`);
  const thousand = Number(n / 1000n); n %= 1000n;
  if (thousand) parts.push(`${below100(thousand)} thousand`);
  if (n > 0n) parts.push(below1000(Number(n)));
  return parts.join(" ");
}

export function amountInWords(value: string | number): string {
  const p = toPaisa(value);
  if (p === null || p < 0n) throw new Error("invalid amount");
  const taka = p / 100n, paisa = Number(p % 100n);
  const s = `${words(taka)} taka${paisa ? ` and ${below100(paisa)} paisa` : ""} only`;
  return s[0].toUpperCase() + s.slice(1);
}
